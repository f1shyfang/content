import { BodyEditor, ValueFields } from './repurpose-fields';
import { BatchPanel } from './repurpose-batch';
import { isWire } from '../../../shared/contracts/wire';
import {
  DirectAdaptations,
  OriginEvidence,
  EvidenceList,
  EvidencePicker,
  ReviewedSupport,
} from './repurpose-evidence';
import type { EvidenceItem } from './repurpose-model';
import {
  attempts,
  attemptFailureCopy,
  attemptStatusCopy,
  candidateAttempt,
  defaultEvidence,
  effectiveBrand,
  evidenceProblem,
  evidenceSummary,
  latestAttempt,
  mayRetry,
  pendingAttempt,
  rowPhase,
  rowPhaseCopy,
  runningAttempt,
  savedOffset,
  segmentStorageLimit,
} from './repurpose-model';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { Body, RepurposeOrigin, RepurposeSet, Workspace } from '../../../shared/schemas/content';
import { repurposeDuplicates, repurposeOriginal, repurposeStale } from '../../../shared/schemas/content';
import type { ContentApi, Session } from './session';
import {
  setForPiece,
  bodyBlockers,
  bodySummary,
  bodyWarnings,
  blankBody,
  convertBody,
  currentRevisionId,
  defaultName,
  defaultTarget,
  describeOrigin,
  duplicateLabels,
  length,
  nameLimit,
  originKey,
  originOptions,
  projectSets,
  rangeSummary,
  rangeValid,
  segmentLimit,
  setStatus,
  sets,
  treatmentCopy,
  treatmentOrder,
  withRange,
} from './repurpose-model';
import type { RepurposeValue, SelectionRange, TargetChannel, Treatment } from './repurpose-model';
import { RepurposeMemoryControl, RetryMemory, AttemptMemory, emptyMemoryChoice, emptyRetryMemory, memoryContextKey, wordingMemory } from './writing-memory-repurpose';
import type { RepurposeMemoryChoice, RetryMemoryState } from './writing-memory-repurpose';
import './repurpose.css';

export type RepurposeRequest = {
  projectId: string;
  origin: RepurposeOrigin | null;
  setId: string | null;
  token: number;
};
type SetupSeed = { origin: RepurposeOrigin | null; value: RepurposeValue | null };
type Route =
  | { kind: 'list' }
  | { kind: 'setup'; seed: SetupSeed }
  | { kind: 'set'; setId: string }
  | { kind: 'origin'; origin: RepurposeOrigin };
type Navigation = { trail: Route[]; at: number };

export function Repurpose({
  workspace,
  api,
  session,
  projectId,
  dirtyPieces,
  request,
  onProject,
  onConsumeRequest,
  onOpenPiece,
}: {
  workspace: Workspace;
  api: ContentApi;
  session: Session;
  projectId: string | null;
  dirtyPieces: Record<string, string[]>;
  request: RepurposeRequest | null;
  onProject: (id: string | null) => void;
  onConsumeRequest: () => void;
  onOpenPiece: (projectId: string, pieceId: string) => void;
}) {
  const project = projectId ? workspace.projects.find((item) => item.id === projectId) : undefined;
  const [nav, setNav] = useState<Navigation>({ trail: [{ kind: 'list' }], at: 0 });
  const route = nav.trail[nav.at] ?? { kind: 'list' };
  const navigation = useRef<HTMLElement>(null);
  useEffect(() => {
    if (route.kind === 'list') return;
    navigation.current?.focus({ preventScroll: true });
    navigation.current?.scrollIntoView({ block: 'start' });
  }, [nav.at, route.kind]);
  const leave = () => !session.adaptationDirty.current || window.confirm('Discard unsaved adaptation edits?');
  const go = (next: Route, saved = false) =>
    (saved || leave()) &&
    setNav((current) => ({ trail: [...current.trail.slice(0, current.at + 1), next], at: current.at + 1 }));
  useEffect(() => {
    setNav({ trail: [{ kind: 'list' }], at: 0 });
  }, [projectId]);
  const token = request?.token ?? null;
  useEffect(() => {
    if (!request || request.projectId !== projectId) return;
    const next: Route = request.setId
      ? { kind: 'set', setId: request.setId }
      : request.origin
        ? { kind: 'setup', seed: { origin: request.origin, value: null } }
        : { kind: 'list' };
    setNav((current) => ({ trail: [...current.trail.slice(0, current.at + 1), next], at: current.at + 1 }));
    onConsumeRequest();
  }, [token]);
  if (!projectId || !project)
    return (
      <div className="content-page">
        <div className="content-heading">
          <div>
            <p className="content-kicker">Repurpose</p>
            <h1>Choose a project</h1>
            <p>Repurposing starts from material saved in one active project.</p>
          </div>
        </div>
        {workspace.projects
          .filter((item) => !item.archived)
          .map((item) => (
            <button className="project-row" key={item.id} onClick={() => onProject(item.id)}>
              <span>
                <strong>{item.name}</strong>
                <small>Open this project's repurposing sets</small>
              </span>
              <span>Choose ↗</span>
            </button>
          ))}
        {workspace.projects.filter((item) => !item.archived).length === 0 && (
          <div className="content-empty">
            <p>
              Create a project first. Repurposing uses its saved pieces, recorded publications and linked sources.
            </p>
          </div>
        )}
      </div>
    );
  const open =
    route.kind === 'set'
      ? sets(workspace).find((item) => item.projectId === projectId && item.id === route.setId)
      : undefined;
  const batch =
    route.kind === 'set'
      ? workspace.repurposeBatches?.find(
          (item) => item.projectId === projectId && (item.id === route.setId || item.id === open?.batchId),
        )
      : undefined;
  const label =
    route.kind === 'list'
      ? 'All sets'
      : route.kind === 'setup'
        ? 'New set'
        : route.kind === 'origin'
          ? describeOrigin(workspace, route.origin).title
          : (open?.value.name ?? 'Set');
  return (
    <div className="content-page">
      <nav ref={navigation} tabIndex={-1} className="repurpose-history" aria-label="Repurpose navigation">
        <button
          disabled={nav.at === 0}
          onClick={() => leave() && setNav((current) => ({ ...current, at: Math.max(0, current.at - 1) }))}
        >
          ← Back
        </button>
        <button
          disabled={nav.at >= nav.trail.length - 1}
          onClick={() =>
            leave() &&
            setNav((current) => ({ ...current, at: Math.min(current.trail.length - 1, current.at + 1) }))
          }
        >
          Forward →
        </button>
        <span aria-live="polite">
          Repurpose · {project.name} · {label}
        </span>
        <button onClick={() => leave() && onProject(null)}>Change project</button>
      </nav>
      {accountReadOnly(session) && (
        <p role="status">
          Repurpose is read-only until this account supports saving adaptations. You can still inspect saved
          versions and open existing drafts.
        </p>
      )}
      {route.kind === 'list' && (
        <SetList
          workspace={workspace}
          projectId={project.id}
          onOpen={(setId) => go({ kind: 'set', setId })}
          onNew={() => go({ kind: 'setup', seed: { origin: null, value: null } })}
        />
      )}
      {route.kind === 'setup' && (
        <Setup
          key={nav.at}
          workspace={workspace}
          api={api}
          session={session}
          projectId={project.id}
          seed={route.seed}
          unsaved={dirtyPieces[project.id] ?? []}
          onCreated={(setId) => go({ kind: 'set', setId }, true)}
          onCancel={() => go({ kind: 'list' })}
        />
      )}
      {route.kind === 'set' &&
        (batch ? (
          <BatchPanel
            key={batch.id}
            initialRowId={open?.id ?? null}
            readOnly={accountReadOnly(session)}
            workspace={workspace}
            api={api}
            session={session}
            batch={batch}
            onOpenPiece={(id) => leave() && onOpenPiece(project.id, id)}
            onList={() => go({ kind: 'list' })}
            onStartFresh={(value) => go({ kind: 'setup', seed: { origin: null, value } })}
          />
        ) : open ? (
          <SetPanel
            key={`${nav.at}:${open.id}`}
            workspace={workspace}
            api={api}
            session={session}
            projectId={project.id}
            set={open}
            onOpenOrigin={(origin) => go({ kind: 'origin', origin })}
            onStartFresh={(value) => go({ kind: 'setup', seed: { origin: null, value } })}
            onOpenPiece={(pieceId) => onOpenPiece(project.id, pieceId)}
            onList={() => go({ kind: 'list' })}
          />
        ) : (
          <div className="content-empty">
            <h2>This set is not available</h2>
            <p>It may belong to another project or account. Open the set list to continue.</p>
            <button onClick={() => go({ kind: 'list' })}>Back to sets</button>
          </div>
        ))}
      {route.kind === 'origin' && (
        <OriginPanel
          key={nav.at}
          workspace={workspace}
          origin={route.origin}
          onOpen={(setId) => go({ kind: 'set', setId })}
          onStart={() => go({ kind: 'setup', seed: { origin: route.origin, value: null } })}
          onList={() => go({ kind: 'list' })}
        />
      )}
    </div>
  );
}

function SetList({
  workspace,
  projectId,
  onOpen,
  onNew,
}: {
  workspace: Workspace;
  projectId: string;
  onOpen: (setId: string) => void;
  onNew: () => void;
}) {
  const rows = projectSets(workspace, projectId);
  const items = rows
    .flatMap((item) => {
      const group = workspace.repurposeBatches?.find((batch) => batch.id === item.batchId);
      if (group && group.rowIds[0] !== item.id) return [];
      const members = group ? rows.filter((row) => row.batchId === group.id) : [item];
      const remaining = members.filter((row) => !row.dismissed && !row.receipt).length;
      const updated =
        members
          .map((row) => row.updatedAt)
          .sort()
          .at(-1) ?? item.updatedAt;
      return [{ item, remaining, updated, count: members.length }];
    })
    .sort((a, b) => Number(!a.remaining) - Number(!b.remaining) || b.updated.localeCompare(a.updated));
  return (
    <>
      <div className="content-heading">
        <div>
          <p className="content-kicker">Repurpose</p>
          <h1>Adapt your material</h1>
          <p>Compare up to four outputs from the same starting version. The original stays intact.</p>
        </div>
        <button className="primary" onClick={onNew}>
          New set
        </button>
      </div>
      {items.length === 0 ? (
        <div className="content-empty">
          <h2>No repurposing sets yet</h2>
          <p>Start from a saved piece, a recorded publication or a linked project source.</p>
        </div>
      ) : (
        <div className="project-list">
          {items.map(({ item, remaining, updated, count }) => {
            const description = describeOrigin(workspace, item.origin);
            const status = item.batchId
              ? remaining
                ? remaining + ' of ' + count + ' open'
                : 'Complete'
              : item.assistance
                ? rowPhaseCopy[rowPhase(workspace, item)]
                : setStatus(repurposeStale(workspace, item), item);
            return (
              <button className="project-row" key={item.id} onClick={() => onOpen(item.id)}>
                <span>
                  <strong>{item.value.name}</strong>
                  <small>
                    {description.kindLabel} · {description.title} · {treatmentCopy[item.value.treatment].label}
                  </small>
                  <small>{bodySummary(item.value.body)}</small>
                  {bodyWarnings(item.value.body).map((warning) => (
                    <small key={warning}>{warning}</small>
                  ))}
                </span>
                <span>
                  {status} · Updated {new Date(updated).toLocaleString()} ↗
                </span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

function accountReadOnly(session: Session) {
  return session.account?.mode === 'account' && session.account.repurposeAccountEnabled !== true;
}

function Comparison({ children }: { children: ReactNode }) {
  const [pane, setPane] = useState<'original' | 'output'>('original');
  return (
    <div className="repurpose-pair" data-pane={pane}>
      <div className="repurpose-tabs" role="group" aria-label="Compare writing">
        <button aria-pressed={pane === 'original'} onClick={() => setPane('original')}>
          Original
        </button>
        <button aria-pressed={pane === 'output'} onClick={() => setPane('output')}>
          Output
        </button>
      </div>
      {children}
    </div>
  );
}

function ExactRange({
  body,
  range,
  onRange,
}: {
  body: Body;
  range: SelectionRange | null;
  onRange: (range: SelectionRange) => void;
}) {
  const [segment, setSegment] = useState(range?.segment ?? 0);
  const [start, setStart] = useState(String(range?.start ?? 0));
  const [end, setEnd] = useState(String(range?.end ?? body.segments[segment]?.length ?? 0));
  const text = body.segments[segment] ?? '';
  const selection = { segment, start: Number(start), end: Number(end) };
  const valid =
    !!start && !!end && rangeValid(text, selection) && !!text.slice(selection.start, selection.end).trim();
  return (
    <details className="history-row">
      <summary>Choose exact offsets</summary>
      <p>Count from zero in the saved text. The end is exclusive. An emoji may take two UTF-16 units.</p>
      {body.segments.length > 1 && (
        <label>
          Original segment
          <select
            value={segment}
            onChange={(event) => {
              const index = Number(event.currentTarget.value);
              setSegment(index);
              setStart('0');
              setEnd(String(body.segments[index]?.length ?? 0));
            }}
          >
            {body.segments.map((_, i) => (
              <option key={i} value={i}>
                Post {i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Start offset
        <input
          type="number"
          min={0}
          max={text.length}
          value={start}
          onChange={(event) => setStart(event.currentTarget.value)}
        />
      </label>
      <label>
        End offset
        <input
          type="number"
          min={1}
          max={text.length}
          value={end}
          onChange={(event) => setEnd(event.currentTarget.value)}
        />
      </label>
      <button disabled={!valid} onClick={() => onRange(selection)}>
        Use excerpt
      </button>
      {!valid && <p role="status">Choose a nonblank range inside this text without splitting a character.</p>}
    </details>
  );
}

function OriginalEditor({
  body,
  onRange,
  firstSegment = 0,
}: {
  body: Body;
  firstSegment?: number;
  onRange: (range: SelectionRange | null) => void;
}) {
  return (
    <div className="repurpose-original">
      {body.segments.map((segment, index) => (
        <label key={index}>
          {body.channel === 'x' ? `Original post ${firstSegment + index + 1}` : 'Original text'}
          <textarea
            className="preserve"
            readOnly
            rows={body.channel === 'x' ? 4 : 10}
            value={segment}
            onSelect={(event) => {
              const input = event.currentTarget;
              if (input.selectionEnd > input.selectionStart)
                onRange({
                  segment: index,
                  start: savedOffset(segment, input.selectionStart),
                  end: savedOffset(segment, input.selectionEnd),
                });
            }}
          />
        </label>
      ))}
    </div>
  );
}
function SelectionSummary({ body, range }: { body: Body; range: SelectionRange | null }) {
  if (!range) return null;
  const segment = body.segments[range.segment] ?? '';
  return (
    <div className="repurpose-selection">
      <strong>Selected wording</strong>
      <p className="preserve">{segment.slice(range.start, range.end)}</p>
    </div>
  );
}
function PreviewBody({ body }: { body: Body }) {
  return (
    <div className="repurpose-preview">
      {body.segments.map((segment, index) => (
        <div className="segment" key={index}>
          <div className="segment-heading">
            <strong>{body.channel === 'x' ? `Post ${index + 1}` : 'Draft'}</strong>
            <span>
              {length(segment)} / {segmentLimit(body.channel)}
            </span>
          </div>
          <p className="preserve">{segment || '—'}</p>
        </div>
      ))}
    </div>
  );
}
function FixedFields({
  body,
  name,
  onChange,
}: {
  body: Body;
  name: string;
  onChange: (next: { body?: Body; name?: string }) => void;
}) {
  return (
    <>
      <label>
        Output name
        <input maxLength={nameLimit} value={name} onChange={(event) => onChange({ name: event.target.value })} />
      </label>
      <p className="inline-note">
        Channel, treatment and direction were fixed when this set started. Start a new set to change them.
      </p>
      <BodyEditor body={body} onChange={(next) => onChange({ body: next })} />
    </>
  );
}

function ContextFields({ value, title }: { value: Record<string, string>; title: string }) {
  return (
    <details>
      <summary>{title}</summary>
      {Object.entries(value).map(([field, text]) => (
        <p className="preserve" key={field}>
          <strong>{field}</strong> · {text || 'Empty'}
        </p>
      ))}
    </details>
  );
}

function ContextConsent({
  consentKey,
  workspace,
  projectId,
  origin,
  evidence,
  includeBrief,
  includeBrand,
  consent,
  onChange,
  onEvidence,
}: {
  consentKey: string;
  workspace: Workspace;
  projectId: string;
  origin: RepurposeOrigin;
  evidence: EvidenceItem[];
  includeBrief: boolean;
  includeBrand: boolean;
  consent: string;
  onChange: (next: { includeBrief?: boolean; includeBrand?: boolean; consent?: string }) => void;
  onEvidence: (evidence: EvidenceItem[]) => void;
}) {
  const project = workspace.projects.find((item) => item.id === projectId);
  const brief = workspace.briefs.find((item) => item.id === project?.briefRevisionId);
  const brand = effectiveBrand(workspace, projectId);
  const problem = evidenceProblem(workspace, projectId, evidence);
  return (
    <div className="content-panel repurpose-context">
      <h3>Evidence and context for the draft</h3>
      <p>
        The provider receives the selected writing, format, treatment, direction and checked sources. Brief and
        brand are optional. {evidenceSummary(evidence)}. Review each excerpt and limitation before you confirm.
      </p>
      {problem && <p role="alert">{problem}</p>}
      <EvidencePicker
        workspace={workspace}
        projectId={projectId}
        origin={origin}
        evidence={evidence}
        onChange={onEvidence}
      />
      <label className="check">
        <input
          type="checkbox"
          disabled={!brief}
          checked={includeBrief}
          onChange={(event) => onChange({ includeBrief: event.target.checked })}
        />{' '}
        Include the project brief
      </label>
      {includeBrief &&
        (brief ? (
          <ContextFields value={brief.value} title="Brief to send" />
        ) : (
          <p className="inline-note">This project has no saved brief yet.</p>
        ))}
      <label className="check">
        <input
          type="checkbox"
          checked={includeBrand}
          onChange={(event) => onChange({ includeBrand: event.target.checked })}
        />{' '}
        Include the effective project brand
      </label>
      <ContextFields value={brand} title="Effective brand" />
      <p>
        Generating uses up to four provider calls within 60 seconds, including one possible correction. A
        suggestion stays here until you create a draft.
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={consent === consentKey}
          onChange={(event) => onChange({ consent: event.target.checked ? consentKey : '' })}
        />{' '}
        I confirm this writing, direction, brief and brand choice, and these evidence excerpts will be sent for
        this draft
      </label>
    </div>
  );
}

function Setup({
  workspace,
  api,
  session,
  projectId,
  seed,
  unsaved,
  onCreated,
  onCancel,
}: {
  workspace: Workspace;
  api: ContentApi;
  session: Session;
  projectId: string;
  seed: SetupSeed;
  unsaved: string[];
  onCreated: (setId: string) => void;
  onCancel: () => void;
}) {
  const project = workspace.projects.find((item) => item.id === projectId);
  const options = originOptions(workspace, projectId);
  const initialTarget: TargetChannel =
    seed.value?.body.channel ??
    (seed.origin ? defaultTarget(workspace, seed.origin, project?.preferredFormat) : 'linkedin');
  const [origin, setOrigin] = useState<RepurposeOrigin | null>(seed.origin);
  const [target, setTarget] = useState<TargetChannel>(initialTarget);
  const [name, setName] = useState(
    seed.value?.name ?? (seed.origin ? defaultName(workspace, seed.origin, initialTarget) : ''),
  );
  const [treatment, setTreatment] = useState<Treatment>(seed.value?.treatment ?? 'adapt');
  const [direction, setDirection] = useState(seed.value?.direction ?? '');
  const [body, setBody] = useState<Body>(seed.value ? { ...seed.value.body } : blankBody(initialTarget));
  const [previousBody, setPreviousBody] = useState<Body | null>(null);
  type Planned = { key: string; mode: 'manual' | 'assisted'; value: RepurposeValue };
  const [extra, setExtra] = useState<Planned[]>([]);
  const [mode, setMode] = useState<'manual' | 'assisted'>('manual');
  const [evidence, setEvidence] = useState<EvidenceItem[]>(() =>
    seed.origin ? defaultEvidence(workspace, projectId, seed.origin) : [],
  );
  const [includeBrief, setIncludeBrief] = useState(false);
  const [includeBrand, setIncludeBrand] = useState(false);
  const [consent, setConsent] = useState('');
  const [memory, setMemory] = useState<RepurposeMemoryChoice>(emptyMemoryChoice);
  const [notice, setNotice] = useState('');
  const operation = useRef<string | null>(null);
  const original = origin ? repurposeOriginal(workspace, withRange(origin, null)) : null;
  const selected = origin ? repurposeOriginal(workspace, origin) : null;
  const [pending, setPending] = useState(false);
  const [awaitingRead, setAwaitingRead] = useState(false);
  const recovered =
    workspace.repurposeBatches?.find((item) => item.operationId === operation.current) ??
    workspace.repurposeSets?.find((item) => item.operationId === operation.current);
  useEffect(() => {
    if (!pending && recovered) onCreated(recovered.id);
  }, [pending, recovered?.id]);
  const description = origin ? describeOrigin(workspace, origin) : null;
  const range = origin?.range ?? null;
  const rangeOk =
    !range ||
    (!!original &&
      range.segment < original.segments.length &&
      rangeValid(original.segments[range.segment] ?? '', range));
  const head = origin ? currentRevisionId(workspace, origin) : null;
  const headDiffers = !!origin && !!head && head !== origin.revisionId;
  const unlinked = origin?.kind === 'source' && !project?.sourceIds.includes(origin.sourceId);
  const needsSave = origin?.kind === 'piece' && unsaved.includes(origin.pieceId);
  useEffect(() => {
    session.adaptationDirty.current =
      pending ||
      extra.length > 0 ||
      body.segments.some(Boolean) ||
      !!direction ||
      treatment !== 'adapt' ||
      (!!origin && name !== defaultName(workspace, origin, initialTarget));
    return () => {
      session.adaptationDirty.current = false;
    };
  }, [pending, body, direction, treatment, name, origin, extra]);
  const ready =
    !unlinked &&
    !accountReadOnly(session) &&
    !needsSave &&
    !pending &&
    !awaitingRead &&
    !project?.archived &&
    !!origin &&
    !!selected &&
    (origin.kind === 'publication' || !headDiffers) &&
    !!original &&
    rangeOk &&
    name.trim().length > 0 &&
    name.length <= nameLimit;
  const consentKey = JSON.stringify([
    origin,
    target,
    treatment,
    direction,
    evidence,
    includeBrief,
    includeBrand,
    memory.selection,
    workspace.revision,
  ]);
  const assistedReady =
    ready &&
    !!session.account?.aiAvailable &&
    consent === consentKey &&
    !memory.blocked &&
    !evidenceProblem(workspace, projectId, evidence);
  const manualReady = ready && !bodyBlockers(body).length;
  const choose = (key: string) => {
    const option = options.find((item) => originKey(item.origin) === key);
    if (
      !option ||
      (origin &&
        body.segments.some(Boolean) &&
        !window.confirm('Clear the current wording and choose a different origin?'))
    )
      return;
    const nextTarget = defaultTarget(workspace, option.origin, project?.preferredFormat);
    setEvidence(defaultEvidence(workspace, projectId, option.origin));
    setConsent('');
    setOrigin(option.origin);
    if (!seed.value || origin) {
      setTarget(nextTarget);
      setName(defaultName(workspace, option.origin, nextTarget));
      setBody(blankBody(nextTarget));
    }
    setPreviousBody(null);
    setNotice('');
  };
  // A source origin's selection is also its evidence item, so both stay in step.
  const setOriginRange = (next: SelectionRange | null) => {
    setOrigin((current) => (current ? withRange(current, next) : current));
    setConsent('');
    if (origin?.kind === 'source')
      setEvidence((items) => [
        { sourceId: origin.sourceId, revisionId: origin.revisionId, range: next },
        ...items.filter((item) => item.revisionId !== origin.revisionId),
      ]);
  };
  const inspectCurrent = () => {
    if (!origin || !head) return;
    const current: RepurposeOrigin =
      origin.kind === 'source'
        ? { kind: 'source', sourceId: origin.sourceId, revisionId: head, range: null }
        : { kind: 'piece', pieceId: origin.pieceId, revisionId: head, range: null };
    const nextTarget = defaultTarget(workspace, current, project?.preferredFormat);
    setEvidence(defaultEvidence(workspace, projectId, current));
    setConsent('');
    setOrigin(current);
    if (!body.segments.some(Boolean)) {
      setTarget(nextTarget);
      setBody(blankBody(nextTarget));
    }
    if (!name.trim()) setName(defaultName(workspace, current, nextTarget));
  };
  const changeTarget = (next: TargetChannel) => {
    if (next === target) return;
    const edited = body.segments.some((segment) => segment.length) || body.segments.length > 1;
    if (
      edited &&
      !window.confirm(
        'Rebuild the draft for the other channel? Your current text stays available as the previous version.',
      )
    )
      return;
    const converted = convertBody(body, next);
    if (converted.segments.some((text) => text.length > segmentStorageLimit)) {
      setNotice('The joined text exceeds 16,000 characters. Shorten it before switching.');
      return;
    }
    setPreviousBody(edited ? body : null);
    setBody(converted);
    setTarget(next);
  };
  const useOriginal = () => {
    if (!selected || origin?.kind === 'source') return;
    const converted = convertBody(selected, target);
    if (converted.segments.some((text) => text.length > segmentStorageLimit)) {
      setNotice('Choose a smaller selection. The result exceeds 16,000 characters.');
      return;
    }
    if (
      body.segments.some((segment) => segment.trim()) &&
      !window.confirm('Replace the draft with the original wording converted to this channel?')
    )
      return;
    setPreviousBody(body);
    setBody(converted);
  };
  const planned = [{ mode, value: { name, body, treatment, direction } }, ...extra];
  const assisted = planned.filter((row) => row.mode === 'assisted');
  const distinct =
    new Set(
      assisted.map(({ value }) => JSON.stringify([value.body.channel, value.treatment, value.direction.trim()])),
    ).size === assisted.length;
  const add = () =>
    setExtra([
      ...extra,
      {
        key: crypto.randomUUID(),
        mode: 'manual',
        value: {
          name: 'Output ' + (extra.length + 2),
          body: blankBody(target === 'x' ? 'linkedin' : 'x'),
          direction: '',
          treatment: treatmentOrder[extra.length + 1] ?? 'angle',
        },
      },
    ]);
  const createBatch = () => {
    if (!origin || pending || session.accountEpoch === null) return;
    if (
      assisted.some((row) => row.value.body.segments.some(Boolean)) &&
      !window.confirm('Clear the wording of outputs marked Generate draft?')
    )
      return;
    operation.current ??= crypto.randomUUID();
    const input = {
      projectId,
      operationId: operation.current,
      expectedRevision: workspace.revision,
      expectedAccountEpoch: session.accountEpoch,
      origin,
      evidence: structuredClone(evidence),
      includeBrief,
      includeBrand,
      outputs: planned.map(({ mode, value }) => ({
        mode,
        value: {
          ...value,
          name: value.name.trim(),
          body: mode === 'assisted' ? blankBody(value.body.channel) : value.body,
        },
      })),
    };
    if (!isWire(input)) {
      setNotice('Shorten the setup to fit 128 KiB. You can edit each output separately after saving.');
      return;
    }
    setPending(true);
    void session
      .mutate(() => api.createRepurposeBatch(input))
      .then((result) => {
        setPending(false);
        if (result?.id) {
          setAwaitingRead(true);
          setNotice('Set saved. Refresh to open the saved version.');
        } else {
          setNotice('The set was not acknowledged. Check the workspace before saving again.');
        }
      });
  };
  const create = () => {
    const epoch = session.accountEpoch;
    if (epoch === null) {
      setNotice('The account is still opening. Try again in a moment.');
      return;
    }
    const generate = mode === 'assisted';
    if (!origin || !(generate ? assistedReady : manualReady)) return;
    if (
      generate &&
      body.segments.some(Boolean) &&
      !window.confirm('Start with a blank output and discard this unsaved wording?')
    )
      return;
    operation.current ??= crypto.randomUUID();
    const value: RepurposeValue = {
      name: name.trim(),
      body: generate ? blankBody(target) : body,
      treatment,
      direction,
    };
    const input = {
      expectedAccountEpoch: epoch,
      expectedRevision: workspace.revision,
      projectId,
      operationId: operation.current,
      origin,
      value,
    };
    // Origin and evidence can point at the same selected range in the editor.
    // The IPC wire accepts trees, so give the evidence its own range objects.
    const assistedInput = {
      ...input,
      evidence: structuredClone(evidence),
      includeBrief,
      includeBrand,
      ...(memory.selection ? { writingSelection: memory.selection } : {}),
      confirmed: true as const,
    };
    if (!isWire(generate ? assistedInput : input)) {
      setNotice('Shorten the output. The encoded save exceeds 128 KiB.');
      return;
    }
    setPending(true);
    void session
      .mutate(() => (generate ? api.startRepurposeGeneration(assistedInput) : api.createRepurposeSet(input)))
      .then((result) => {
        setPending(false);
        if (result?.id) {
          setAwaitingRead(true);
          setNotice('Set saved. Refresh to open the saved version.');
        } else
          setNotice(
            'The set was not acknowledged. Your setup is retained; review the workspace status before trying again.',
          );
      });
  };
  return (
    <>
      <button className="text-button" onClick={onCancel}>
        ← All sets
      </button>
      <div className="content-heading">
        <div>
          <p className="content-kicker">New set</p>
          <h1>Adapt one version</h1>
          <p>Plan up to four outputs. Saving a group sends nothing to the provider.</p>
        </div>
      </div>
      <Comparison>
        <section className="writing-area">
          <h2>1. Choose the starting version</h2>
          <label>
            Starting version
            <select value={origin ? originKey(origin) : ''} onChange={(event) => choose(event.target.value)}>
              <option value="">Choose a version</option>
              {options.map((option) => (
                <option key={originKey(option.origin)} value={originKey(option.origin)}>
                  {option.group} · {option.title} · {option.detail}
                </option>
              ))}
            </select>
          </label>
          {description && (
            <p>
              <strong>{description.kindLabel}</strong> · {description.detail} · revision{' '}
              {description.revisionId.slice(0, 8)}
            </p>
          )}
          {origin?.kind === 'publication' && <p>This version preserves the recorded public wording.</p>}
          {headDiffers && origin?.kind !== 'publication' && (
            <p>
              This version is not the current one.{' '}
              <button onClick={inspectCurrent}>Use the current version instead</button>
            </p>
          )}
          {origin?.kind === 'publication' && headDiffers && (
            <p>
              A newer draft exists. <button onClick={inspectCurrent}>Start from the current draft instead</button>
            </p>
          )}
          {original && (
            <>
              <p>Select text inside one segment to start from an excerpt, or keep the whole version.</p>
              <OriginalEditor body={original} onRange={setOriginRange} />
              <div className="button-row">
                <button onClick={() => setOriginRange(null)}>Use the whole version</button>
                <span>{rangeSummary(range, origin?.kind)}</span>
              </div>
              <ExactRange
                key={origin ? originKey(origin) : ''}
                body={original}
                range={range}
                onRange={setOriginRange}
              />
              <SelectionSummary body={original} range={range} />
            </>
          )}
          {origin && !original && (
            <p role="alert">
              That version is no longer available in this workspace. Choose another starting version.
            </p>
          )}
          {origin && <OriginEvidence workspace={workspace} origin={origin} />}
          {unlinked && <p role="alert">This source was unlinked. Choose a linked source.</p>}
          {needsSave && <p role="alert">Save the draft in Write first, then choose the saved version.</p>}
          {!rangeOk && (
            <p role="alert">That selection is not usable. Choose a contiguous selection inside one segment.</p>
          )}
        </section>
        <section className="writing-area">
          <h2>2. Choose what to make</h2>
          <div className="repurpose-fields">
            <fieldset disabled={pending || awaitingRead || accountReadOnly(session)}>
              <div className="button-row" role="group" aria-label="Writing mode">
                <button
                  aria-pressed={mode === 'manual'}
                  onClick={() => {
                    setMode('manual');
                    setConsent('');
                  }}
                >
                  Write myself
                </button>
                <button aria-pressed={mode === 'assisted'} onClick={() => setMode('assisted')}>
                  Generate draft
                </button>
              </div>
              <ValueFields
                withBody={mode === 'manual'}
                target={target}
                body={body}
                name={name}
                treatment={treatment}
                direction={direction}
                onChange={(next) => {
                  setConsent('');
                  if (next.target) {
                    changeTarget(next.target);
                  }
                  if (next.body) setBody(next.body);
                  if (next.name !== undefined) setName(next.name);
                  if (next.treatment) setTreatment(next.treatment);
                  if (next.direction !== undefined) setDirection(next.direction);
                }}
              />
              {mode === 'manual' ? (
                <div className="button-row">
                  {origin && origin.kind !== 'source' && (
                    <button disabled={!selected} onClick={useOriginal}>
                      Use original wording
                    </button>
                  )}
                  {previousBody && (
                    <button
                      onClick={() => {
                        setTarget(previousBody.channel);
                        setBody(previousBody);
                        setPreviousBody(null);
                      }}
                    >
                      Restore previous text
                    </button>
                  )}
                </div>
              ) : (
                !extra.length &&
                origin && (
                  <>
                    {!session.account?.aiAvailable && (
                      <p role="status">Assistance is unavailable. Choose Write myself to continue offline.</p>
                    )}
                    <ContextConsent
                      consentKey={consentKey}
                      workspace={workspace}
                      projectId={projectId}
                      origin={origin}
                      evidence={evidence}
                      includeBrief={includeBrief}
                      includeBrand={includeBrand}
                      consent={consent}
                      onChange={(next) => {
                        if (next.includeBrief !== undefined) {
                          setIncludeBrief(next.includeBrief);
                          setConsent('');
                        }
                        if (next.includeBrand !== undefined) {
                          setIncludeBrand(next.includeBrand);
                          setConsent('');
                        }
                        if (next.consent !== undefined) setConsent(next.consent);
                      }}
                      onEvidence={(next) => {
                        setEvidence(next);
                        setConsent('');
                      }}
                    />
                    <RepurposeMemoryControl
                      key={target}
                      api={api}
                      session={session}
                      projectId={projectId}
                      channel={target}
                      contextKey={memoryContextKey(workspace, projectId)}
                      label="this output"
                      disabled={pending || awaitingRead || accountReadOnly(session)}
                      onChange={(choice) => {
                        setMemory(choice);
                        setConsent('');
                      }}
                    />
                  </>
                )
              )}
              {extra.map((row, index) => {
                const update = (patch: Partial<Planned>) =>
                  setExtra((items) => items.map((item) => (item.key === row.key ? { ...item, ...patch } : item)));
                return (
                  <fieldset key={row.key} className="content-panel">
                    <legend>Output {index + 2}</legend>
                    <label>
                      Writing mode
                      <select
                        value={row.mode}
                        onChange={(event) =>
                          update({ mode: event.target.value === 'manual' ? 'manual' : 'assisted' })
                        }
                      >
                        <option value="manual">Write myself</option>
                        <option value="assisted">Generate draft</option>
                      </select>
                    </label>
                    <ValueFields
                      {...row.value}
                      target={row.value.body.channel}
                      withBody={row.mode === 'manual'}
                      onChange={({ target: channel, ...patch }) => {
                        if (
                          channel &&
                          row.value.body.segments.some(Boolean) &&
                          !window.confirm('Convert this wording for the other channel?')
                        )
                          return;
                        const converted = channel
                          ? convertBody(row.value.body, channel)
                          : (patch.body ?? row.value.body);
                        if (
                          channel &&
                          converted.segments.some((segment) => segment.length > segmentStorageLimit)
                        ) {
                          setNotice('Shorten the wording before joining these posts.');
                          return;
                        }
                        update({ value: { ...row.value, ...patch, body: converted } });
                      }}
                    />
                    <button onClick={() => setExtra(extra.filter((item) => item.key !== row.key))}>
                      Remove output {index + 2}
                    </button>
                  </fieldset>
                );
              })}
              {extra.length < 3 && <button onClick={add}>Add another output</button>}
              {extra.length > 0 && origin && (
                <>
                  <h3>Shared evidence</h3>
                  <EvidencePicker
                    workspace={workspace}
                    projectId={projectId}
                    origin={origin}
                    evidence={evidence}
                    onChange={setEvidence}
                  />
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={includeBrief}
                      onChange={(e) => setIncludeBrief(e.target.checked)}
                    />{' '}
                    Include the project brief
                  </label>
                  <ContextFields value={effectiveBrand(workspace, projectId)} title="Effective brand" />
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={includeBrand}
                      onChange={(e) => setIncludeBrand(e.target.checked)}
                    />{' '}
                    Include the effective project brand
                  </label>
                  <p>
                    {assisted.length} assisted outputs · up to {4 * assisted.length} provider calls if you generate
                    them all. Choose which to send after saving.
                  </p>
                  {!distinct && (
                    <p role="alert">
                      Give each assisted output on the same channel a distinct treatment or direction.
                    </p>
                  )}
                  {!!assisted.length && evidenceProblem(workspace, projectId, evidence) && (
                    <p role="alert">{evidenceProblem(workspace, projectId, evidence)}</p>
                  )}
                </>
              )}
            </fieldset>
          </div>
          <div className="button-row">
            {extra.length ? (
              <button
                className="primary"
                disabled={
                  !ready ||
                  !distinct ||
                  planned.some(
                    ({ mode, value }) =>
                      !value.name.trim() ||
                      (mode === 'manual' &&
                        !(value.body.segments.length === 1 && value.body.segments[0] === '') &&
                        !!bodyBlockers(value.body).length),
                  ) ||
                  (!!assisted.length && !!evidenceProblem(workspace, projectId, evidence))
                }
                onClick={createBatch}
              >
                Save {planned.length} outputs
              </button>
            ) : mode === 'manual' ? (
              <button className="primary" disabled={!manualReady} onClick={create}>
                Create set
              </button>
            ) : (
              <button className="primary" disabled={!assistedReady} onClick={create}>
                Generate suggestion
              </button>
            )}
          </div>
          <p role="status">{notice}</p>
          {notice && <button onClick={() => void session.refresh()}>Check saved workspace</button>}
        </section>
      </Comparison>
    </>
  );
}

function SetPanel({
  workspace,
  api,
  session,
  projectId,
  set,
  onOpenOrigin,
  onStartFresh,
  onOpenPiece,
  onList,
}: {
  workspace: Workspace;
  api: ContentApi;
  session: Session;
  projectId: string;
  set: RepurposeSet;
  onOpenOrigin: (origin: RepurposeOrigin) => void;
  onStartFresh: (value: RepurposeValue) => void;
  onOpenPiece: (pieceId: string) => void;
  onList: () => void;
}) {
  const [pending, setPending] = useState(false);
  const stale = repurposeStale(workspace, set);
  const phase = rowPhase(workspace, set);
  const run = runningAttempt(set);
  const replacement = pendingAttempt(set);
  const candidate = candidateAttempt(set);
  const latest = latestAttempt(set);
  const retryOperation = useRef<{ key: string; id: string } | null>(null);
  const duplicates = repurposeDuplicates(workspace, set);
  const duplicatesKey = set.version + ':' + duplicates.join(',');
  const description = describeOrigin(workspace, set.origin);
  const receipt = set.receipt;
  const [name, setName] = useState(set.value.name);
  const [treatment, setTreatment] = useState(set.value.treatment);
  const [direction, setDirection] = useState(set.value.direction);
  const [body, setBody] = useState<Body>(set.value.body);
  const [previousBody, setPreviousBody] = useState<Body | null>(null);
  const [dirty, setDirty] = useState(false);
  const [baseVersion, setBaseVersion] = useState(set.version);
  const submitted = useRef<{ version: number; value: RepurposeValue } | null>(null);
  useEffect(() => {
    if (
      set.receipt ||
      set.dismissed ||
      !submitted.current ||
      set.version !== submitted.current.version ||
      JSON.stringify(set.value) !== JSON.stringify(submitted.current.value)
    )
      return;
    submitted.current = null;
    setDirty(false);
    setBaseVersion(set.version);
    setNotice('Saved output confirmed.');
  }, [set.version, baseVersion, set.value]);
  const [retryConfirmation, setRetryConfirmation] = useState('');
  const [retryMemory, setRetryMemory] = useState<RetryMemoryState>(emptyRetryMemory);
  const [memoryAck, setMemoryAck] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<'origin' | 'current'>('origin');
  const operation = useRef<{ key: string; id: string } | null>(null);
  const memoryUnderReview = wordingMemory(workspace, set, projectId);
  const changedWording = memoryUnderReview.changed ? memoryUnderReview.attempt : null;
  useEffect(() => {
    setConfirmed(null);
    setMemoryAck(false);
  }, [duplicatesKey, changedWording?.id]);
  useEffect(() => {
    if (dirty || set.version === baseVersion) return;
    setName(set.value.name);
    setTreatment(set.value.treatment);
    setDirection(set.value.direction);
    setBody(set.value.body);
    setBaseVersion(set.version);
  }, [set.version, set.updatedAt, dirty, baseVersion]);
  const head = currentRevisionId(workspace, set.origin);
  const headDiffers = !!head && head !== set.origin.revisionId;
  const previewOrigin: RepurposeOrigin =
    preview === 'current' && head
      ? set.origin.kind === 'source'
        ? { kind: 'source', sourceId: set.origin.sourceId, revisionId: head, range: null }
        : { kind: 'piece', pieceId: set.origin.pieceId, revisionId: head, range: null }
      : set.origin;
  const previewed = repurposeOriginal(workspace, previewOrigin);
  const status = set.assistance ? rowPhaseCopy[phase] : setStatus(stale, set);
  const editable =
    !accountReadOnly(session) &&
    !workspace.projects.find((p) => p.id === projectId)?.archived &&
    !set.dismissed &&
    !receipt &&
    !run &&
    !replacement;
  useEffect(() => {
    session.adaptationDirty.current = dirty || pending;
    return () => {
      session.adaptationDirty.current = false;
    };
  }, [dirty, pending]);
  const conflict = dirty && set.version !== baseVersion;
  const value: RepurposeValue = { name: name.trim(), body, treatment, direction };
  const acknowledged = duplicates.length === 0 || confirmed === duplicatesKey;
  const memoryAcknowledged = !memoryUnderReview.changed || memoryAck;
  const canAccept =
    !pending &&
    baseVersion === set.version &&
    editable &&
    !stale &&
    !dirty &&
    !conflict &&
    acknowledged &&
    memoryAcknowledged &&
    name.trim().length > 0 &&
    bodyBlockers(body).length === 0;
  const save = () => {
    const epoch = session.accountEpoch;
    if (epoch === null || !editable) return;
    if (pending || stale || bodyBlockers(body).length || !name.trim()) return;
    if (conflict && !window.confirm('Replace the newer saved output with your local wording?')) return;
    const input = {
      expectedAccountEpoch: epoch,
      expectedRevision: workspace.revision,
      projectId,
      setId: set.id,
      expectedVersion: set.version,
      action: { kind: 'edit' as const, value },
    };
    if (!isWire(input)) {
      setNotice('Shorten the output. The encoded save exceeds 128 KiB.');
      return;
    }
    setPending(true);
    submitted.current = { version: set.version + 1, value };
    void session
      .mutate(() => api.saveRepurposeOutput(input))
      .then((result) => {
        setPending(false);
        if (result) {
          // Only the matching workspace snapshot releases the local buffer.
          setNotice('Output saved.');
        } else setNotice('Check the saved version before trying again. Your local writing is retained.');
      });
  };
  const dismiss = () => {
    const epoch = session.accountEpoch;
    if (epoch === null || (!editable && !replacement)) return;
    if (!dismissing || dirty || pending) return;
    setPending(true);
    void session
      .mutate(() =>
        api.saveRepurposeOutput({
          expectedAccountEpoch: epoch,
          expectedRevision: workspace.revision,
          projectId,
          setId: set.id,
          expectedVersion: set.version,
          action: { kind: 'dismiss' },
        }),
      )
      .then((result) => {
        setPending(false);
        setNotice(
          result
            ? 'Output dismissed. The set keeps the closed row.'
            : 'The dismissal was not acknowledged. Review the workspace status before trying again.',
        );
      });
  };
  const editedSinceReview =
    !!candidate?.suggestion && JSON.stringify(candidate.suggestion.segments) !== JSON.stringify(body.segments);
  const stop = () => {
    const epoch = session.accountEpoch;
    if (epoch === null || !run || pending) return;
    setPending(true);
    void session
      .mutate(() =>
        api.stopRepurposeGeneration({
          expectedAccountEpoch: epoch,
          expectedRevision: workspace.revision,
          projectId,
          setId: set.id,
          expectedVersion: set.version,
          attemptId: run.id,
        }),
      )
      .then((result) => {
        setPending(false);
        setNotice(
          result
            ? 'Stop requested. A late result cannot replace your text.'
            : 'The stop was not acknowledged. Review the workspace status; no second request was sent.',
        );
      });
  };
  const retry = () => {
    const epoch = session.accountEpoch;
    if (epoch === null || !session.account?.aiAvailable || !latest || dirty || !mayRetry(phase) || stale || pending) return;
    if (retryConfirmation !== latest.id || retryMemory.blocked) return;
    setRetryConfirmation('');
    const key = `${set.id}:${latest.id}:${JSON.stringify(retryMemory.selection)}`;
    if (!retryOperation.current || retryOperation.current.key !== key)
      retryOperation.current = { key, id: crypto.randomUUID() };
    const operationId = retryOperation.current.id;
    setPending(true);
    void session
      .mutate(() =>
        api.retryRepurposeOutput({
          expectedAccountEpoch: epoch,
          expectedRevision: workspace.revision,
          projectId,
          setId: set.id,
          expectedVersion: set.version,
          attemptId: latest.id,
          operationId,
          ...(retryMemory.selection ? { writingSelection: retryMemory.selection } : {}),
          confirmed: true,
        }),
      )
      .then((result) => {
        setPending(false);
        if (result) {
          retryOperation.current = null;
          setRetryMemory(emptyRetryMemory);
          setNotice(
            retryMemory.selection
              ? 'Retry started with the reviewed selection. Your saved text stays until you choose a reviewed suggestion.'
              : 'Retry started without writing memory. Your saved text stays until you choose a reviewed suggestion.',
          );
        } else
          setNotice(
            'The retry was not acknowledged. Review the workspace status before trying again; no second request was sent.',
          );
      });
  };
  const choose = (attemptId: string, useSuggestion: boolean, suggestion: Body | null) => {
    const epoch = session.accountEpoch;
    if (epoch === null || pending || (dirty && useSuggestion) || stale) return;
    if (
      useSuggestion &&
      suggestion &&
      JSON.stringify(suggestion.segments) !== JSON.stringify(set.value.body.segments) &&
      !window.confirm('Replace your current saved text with this suggestion?')
    )
      return;
    setPending(true);
    void session
      .mutate(() =>
        api.saveRepurposeOutput({
          expectedAccountEpoch: epoch,
          expectedRevision: workspace.revision,
          projectId,
          setId: set.id,
          expectedVersion: set.version,
          action: { kind: 'choose', attemptId, useSuggestion },
        }),
      )
      .then((result) => {
        setPending(false);
        if (result) {
          setNotice(
            useSuggestion
              ? 'The suggestion replaced your saved text.'
              : 'Your saved text is kept; the pending suggestion stays available for comparison.',
          );
        } else
          setNotice(
            'The choice was not acknowledged. Your text is retained; review the workspace status before trying again.',
          );
      });
  };
  const accept = () => {
    const epoch = session.accountEpoch;
    if (epoch === null || !canAccept) return;
    const key = `${set.id}:${duplicatesKey}:${memoryUnderReview.changed ? memoryUnderReview.attempt?.id ?? '' : ''}`;
    if (!operation.current || operation.current.key !== key) operation.current = { key, id: crypto.randomUUID() };
    const operationId = operation.current.id;
    setPending(true);
    void session
      .mutate(() =>
        api.acceptRepurposeOutputs({
          expectedAccountEpoch: epoch,
          expectedRevision: workspace.revision,
          projectId,
          setId: set.id,
          expectedVersion: set.version,
          operationId,
          duplicateIds: [...duplicates],
          ...(memoryUnderReview.changed ? { acknowledgeWritingChange: true } : {}),
        }),
      )
      .then((result) => {
        setPending(false);
        if (result) {
          operation.current = null;
          setNotice('Draft created. The original is unchanged.');
        } else
          setNotice(
            'The request was not acknowledged. Review the latest workspace before trying again; no retry was sent.',
          );
      });
  };
  return (
    <>
      <button className="text-button" onClick={onList}>
        ← All sets
      </button>
      <div className="content-heading">
        <div>
          <p className="content-kicker" role="status">
            {status} · {treatmentCopy[set.value.treatment].label}
          </p>
          <h1>{name || 'Untitled output'}</h1>
          <p>
            {description.kindLabel} · {description.title} · {description.detail}
          </p>
        </div>
        <div className="button-row">
          <button onClick={() => onOpenOrigin(set.origin)}>Open original version</button>
        </div>
      </div>
      {receipt && stale && <p role="status">{stale} The created draft keeps its own review status.</p>}
      {receipt && (
        <div className="content-panel">
          <h3>Draft created</h3>
          <p>This set produced one new piece. The original keeps its own wording, date and publication record.</p>
          <button className="primary" onClick={() => onOpenPiece(receipt.pieceId)}>
            Open draft
          </button>
          <p>
            Revision {receipt.revisionId.slice(0, 8)} · operation {receipt.operationId.slice(0, 8)}
          </p>
        </div>
      )}
      {set.dismissed && !receipt && (
        <div className="content-panel">
          <h3>Dismissed</h3>
          <p>This output is closed. Its text is kept for inspection and cannot be accepted.</p>
          <button onClick={() => onStartFresh(dirty ? value : set.value)}>Start with current material</button>
        </div>
      )}
      {stale && !receipt && !set.dismissed && (
        <div className="content-panel" role="alert">
          <h3>This set is stale</h3>
          <p>{stale}</p>
          <p>
            Acceptance is blocked until a new set is started from current material. Your writing stays here for
            reference.
          </p>
          <button onClick={() => onStartFresh(dirty ? value : set.value)}>Start with current material</button>
        </div>
      )}
      {run && (
        <div className="content-panel repurpose-state" role="status">
          <h3>Generating this output</h3>
          <p>
            Started {new Date(run.startedAt).toLocaleTimeString()}. One suggestion is produced at a time. Editing
            and acceptance wait until it finishes.
          </p>
          <p>Leaving this view does not cancel the request. Stop keeps your saved text and discards the result.</p>
          <button disabled={pending || accountReadOnly(session)} onClick={stop}>
            Stop
          </button>
        </div>
      )}
      {replacement && replacement.suggestion && (
        <div className="content-panel repurpose-state">
          <h3>Ready to compare</h3>
          <p>A retry produced a new suggestion. Your saved text is unchanged until you choose one.</p>
          <div className="repurpose-pair">
            <section>
              <h4>Your saved text</h4>
              <PreviewBody body={set.value.body} />
            </section>
            <section>
              <h4>Reviewed suggestion</h4>
              <PreviewBody body={replacement.suggestion} />
              <p className="inline-note">{replacement.explanation}</p>
              <ReviewedSupport workspace={workspace} attempt={replacement} />
              <AttemptMemory workspace={workspace} attempt={replacement} projectId={projectId} />
            </section>
          </div>
          {dirty && (
            <p role="alert">
              Your unsaved text is kept separately. Decide on the suggestion first, then save your version.
            </p>
          )}
          <div className="button-row">
            <button
              disabled={pending || !!stale || accountReadOnly(session)}
              onClick={() => choose(replacement.id, false, null)}
            >
              Keep my text
            </button>
            <button
              className="primary"
              disabled={pending || dirty || !!stale || accountReadOnly(session)}
              onClick={() => choose(replacement.id, true, replacement.suggestion)}
            >
              Use this suggestion
            </button>
          </div>
        </div>
      )}
      {candidate && candidate.suggestion && !replacement && (
        <div className="content-panel">
          <h3>Reviewed suggestion</h3>
          <p>{candidate.explanation}</p>
          <ReviewedSupport workspace={workspace} attempt={candidate} />
          <AttemptMemory workspace={workspace} attempt={candidate} projectId={projectId} />
          {editedSinceReview && (
            <p role="status">
              Edited since the automated check. The original suggestion is kept below and the review does not cover
              your changes.
            </p>
          )}
          <details>
            <summary>Original suggestion from this attempt</summary>
            <PreviewBody body={candidate.suggestion} />
          </details>
          {editable && (
            <button
              disabled={pending || dirty || !!stale || accountReadOnly(session)}
              onClick={() => choose(candidate.id, true, candidate.suggestion)}
            >
              Restore original suggestion
            </button>
          )}
        </div>
      )}
      {(phase === 'failed' || phase === 'stopped' || phase === 'interrupted') && latest && (
        <div className="content-panel repurpose-state" role={phase === 'failed' ? 'alert' : 'status'}>
          <h3>{rowPhaseCopy[phase]}</h3>
          <p>
            {latest.writingRevoked ? 'Writing preferences changed. Review and send again.' : latest.status === 'failed' && latest.failure
              ? attemptFailureCopy[latest.failure]
              : phase === 'stopped'
                ? 'You stopped this request. A late result cannot return.'
                : 'This request was interrupted, for example by closing Content. Nothing resumed automatically.'}
          </p>
          <p>
            You can edit the blank output yourself, or retry explicitly. Provider usage may already have occurred.
          </p>

          {stale && (
            <p className="inline-note">Retrying is blocked until a new set starts from current material.</p>
          )}
        </div>
      )}
      {set.assistance && editable && !stale && !session.account?.aiAvailable && (
        <p role="status">Assistance is unavailable. You can still edit this output and create a draft.</p>
      )}
      {set.assistance &&
        editable &&
        !stale &&
        session.account?.aiAvailable &&
        mayRetry(phase) &&
        latest &&
        (retryConfirmation === latest.id ? (
          <div className="content-panel">
            <p>
              Send this output and its selected evidence again? This can use up to four more provider calls within 60
              seconds. Your saved text and earlier suggestions stay available.
            </p>
            <RetryMemory
              workspace={workspace}
              api={api}
              session={session}
              projectId={projectId}
              channel={set.value.body.channel}
              contextKey={memoryContextKey(workspace, projectId)}
              attempt={latest}
              label="this output"
              disabled={pending || dirty}
              onChange={setRetryMemory}
            />
            <button disabled={pending || dirty || retryMemory.blocked !== ''} onClick={retry}>
              Confirm retry
            </button>
            <button
              onClick={() => {
                setRetryConfirmation('');
                setRetryMemory(emptyRetryMemory);
              }}
            >
              Cancel
            </button>
            <p className="writing-memory-help">
              {retryMemory.selection
                ? 'This retry sends the reviewed writing memory selection.'
                : 'This retry sends no writing preference.'}
            </p>
          </div>
        ) : (
          <button
            disabled={pending || dirty}
            onClick={() => {
              setRetryMemory(emptyRetryMemory);
              setRetryConfirmation(latest.id);
            }}
          >
            Try again
          </button>
        ))}
      {replacement &&
        !accountReadOnly(session) &&
        (dismissing ? (
          <>
            <button disabled={pending || dirty} onClick={dismiss}>
              Confirm dismissal
            </button>
            <button onClick={() => setDismissing(false)}>Keep editing</button>
          </>
        ) : (
          <button disabled={pending || dirty} onClick={() => setDismissing(true)}>
            Dismiss
          </button>
        ))}
      <Comparison>
        <section className="writing-area">
          <h2>Writing to adapt</h2>
          <p>
            {rangeSummary(set.origin.range, set.origin.kind)} · revision {set.origin.revisionId.slice(0, 8)}
          </p>
          {headDiffers && (
            <div className="button-row">
              <button onClick={() => setPreview(preview === 'origin' ? 'current' : 'origin')}>
                {preview === 'origin' ? 'View current version' : 'Back to the saved version'}
              </button>
              <span>
                {preview === 'current'
                  ? 'Previewing the current version. This set still starts from the saved revision.'
                  : 'The current version is not part of this set.'}
              </span>
            </div>
          )}
          {previewed ? (
            <>
              <OriginalEditor
                body={previewed}
                firstSegment={previewOrigin.range?.segment ?? 0}
                onRange={() => {}}
              />
              <p className="inline-note">
                The starting selection is fixed for this set. Start a new set to use different material.
              </p>
              <OriginEvidence workspace={workspace} origin={previewOrigin} />
            </>
          ) : (
            <p role="alert">
              The starting version is not available. {editable ? 'Start a new set from current material.' : ''}
            </p>
          )}
          {set.assistance && (
            <>
              <EvidenceList
                workspace={workspace}
                evidence={set.assistance.evidence}
                heading="Sources supporting facts"
              />
              {set.assistance.brand && <ContextFields value={set.assistance.brand} title="Included brand" />}
              {set.assistance.includeBrief && (
                <ContextFields
                  value={workspace.briefs.find((item) => item.id === set.context.briefRevisionId)?.value ?? {}}
                  title="Included brief"
                />
              )}
            </>
          )}
        </section>
        <section className="writing-area">
          <h2>Your output</h2>
          <p>
            Saved version {set.version} · {set.value.direction}
          </p>
          {dirty && !editable && (
            <div role="alert">
              This output closed elsewhere. Copy your unsaved wording before leaving.
              <textarea readOnly value={body.segments.join('\n\n')} />
            </div>
          )}
          {editable ? (
            <fieldset disabled={pending || accountReadOnly(session)}>
              {set.assistance ? (
                <FixedFields
                  body={body}
                  name={name}
                  onChange={(next) => {
                    if (next.body) setBody(next.body);
                    if (next.name !== undefined) setName(next.name);
                    submitted.current = null;
                    setDirty(true);
                  }}
                />
              ) : (
                <ValueFields
                  target={body.channel}
                  body={body}
                  name={name}
                  treatment={treatment}
                  direction={direction}
                  onChange={(next) => {
                    if (next.target) {
                      if (next.target !== body.channel) {
                        const edited = body.segments.some((segment) => segment.length) || body.segments.length > 1;
                        if (
                          edited &&
                          !window.confirm(
                            'Rebuild the draft for the other channel? Your current text stays available as the previous version.',
                          )
                        )
                          return;
                        const converted = convertBody(body, next.target);
                        if (converted.segments.some((text) => text.length > segmentStorageLimit)) {
                          setNotice(
                            'Shorten the text before switching. The joined post exceeds 16,000 characters.',
                          );
                          return;
                        }
                        setPreviousBody(edited ? body : null);
                        setBody(converted);
                      }
                    }
                    if (next.body) setBody(next.body);
                    if (next.name !== undefined) setName(next.name);
                    if (next.treatment) setTreatment(next.treatment);
                    if (next.direction !== undefined) setDirection(next.direction);
                    submitted.current = null;
                    setDirty(true);
                  }}
                />
              )}
              <div className="button-row">
                {set.origin.kind !== 'source' && (
                  <button
                    disabled={!previewed || preview !== 'origin'}
                    onClick={() => {
                      const original = repurposeOriginal(workspace, set.origin);
                      if (!original) return;
                      if (
                        body.segments.some((segment) => segment.trim()) &&
                        !window.confirm('Replace the draft with the original wording converted to this channel?')
                      )
                        return;
                      const converted = convertBody(original, body.channel);
                      if (converted.segments.some((t) => t.length > segmentStorageLimit)) {
                        setNotice(
                          'Choose a smaller selection in a new set. The joined post exceeds 16,000 characters.',
                        );
                        return;
                      }
                      submitted.current = null;
                      setPreviousBody(body);
                      setBody(converted);
                      setDirty(true);
                    }}
                  >
                    Use original wording
                  </button>
                )}
                {previousBody && (
                  <button
                    onClick={() => {
                      submitted.current = null;
                      setBody(previousBody);
                      setPreviousBody(null);
                      setDirty(true);
                    }}
                  >
                    Restore previous text
                  </button>
                )}
              </div>
              <p>
                {set.value.body.channel === body.channel
                  ? ''
                  : `Changed from ${set.value.body.channel === 'x' ? 'X' : 'LinkedIn'} since the saved version.`}
              </p>
              {conflict && (
                <p role="alert">
                  The saved output changed elsewhere. Your text is retained; save again to apply your version.
                </p>
              )}
              {!dirty && duplicates.length > 0 && (
                <div className="content-panel">
                  <h3>Exact duplicate</h3>
                  <p>
                    This text matches {duplicateLabels(workspace, duplicates).join(', ')}. Keeping an intentional
                    duplicate needs explicit confirmation.
                  </p>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={confirmed === duplicatesKey}
                      onChange={(event) => setConfirmed(event.target.checked ? duplicatesKey : null)}
                    />{' '}
                    Keep this duplicate on purpose
                  </label>
                </div>
              )}
              {!dirty && changedWording && (
                <div className="content-panel">
                  <h3>Writing preferences changed</h3>
                  <p>
                    This wording came from a reviewed suggestion produced with writing preferences that have changed
                    since. The saved preferences are unchanged, and no sibling output is affected.
                  </p>
                  <AttemptMemory
                    workspace={workspace}
                    attempt={changedWording}
                    projectId={projectId}
                  />
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={memoryAck}
                      onChange={(event) => setMemoryAck(event.target.checked)}
                    />{' '}
                    Keep this wording and acknowledge the changed writing preferences
                  </label>
                </div>
              )}
              <div className="button-row">
                <button disabled={!dirty || !!stale || !name.trim() || !!bodyBlockers(body).length} onClick={save}>
                  Save output
                </button>
                <button className="primary" disabled={!canAccept} onClick={accept}>
                  Create draft
                </button>
                {dismissing ? (
                  <>
                    <span>Close this saved output permanently?</span>
                    <button disabled={dirty} onClick={dismiss}>
                      Confirm dismissal
                    </button>
                    <button onClick={() => setDismissing(false)}>Keep editing</button>
                  </>
                ) : (
                  <button disabled={dirty} onClick={() => setDismissing(true)}>
                    Dismiss
                  </button>
                )}
                <span>{dirty ? 'Unsaved output' : 'Saved output'}</span>
              </div>
              {dirty && (
                <p className="inline-note">
                  Save the output before creating a draft so acceptance uses your acknowledged text.
                </p>
              )}
            </fieldset>
          ) : (
            <>
              <p className="preserve">{set.value.body.segments.join('\n\n')}</p>
              {receipt && <p>This is the first accepted version. Open the draft to see later edits.</p>}
            </>
          )}
          {set.assistance && (set.attempts?.length ?? 0) > 0 && (
            <details className="repurpose-attempts">
              <summary>Attempt history ({set.attempts?.length})</summary>
              {attempts(set).map((attempt) => (
                <div className="repurpose-attempt" key={attempt.id}>
                  <p>
                    <strong>{attemptStatusCopy[attempt.status]}</strong> · started{' '}
                    {new Date(attempt.startedAt).toLocaleString()}
                    {attempt.finishedAt ? ` · finished ${new Date(attempt.finishedAt).toLocaleString()}` : ''}
                  </p>
                  {attempt.failure && <p>{attemptFailureCopy[attempt.failure]}</p>}
                  <AttemptMemory workspace={workspace} attempt={attempt} projectId={projectId} />
                  {attempt.explanation && <p className="inline-note">{attempt.explanation}</p>}
                  <ReviewedSupport workspace={workspace} attempt={attempt} />
                  {attempt.suggestion && (
                    <details>
                      <summary>Suggestion from this attempt</summary>
                      <PreviewBody body={attempt.suggestion} />
                    </details>
                  )}
                  {attempt.suggestion && editable && !stale && attempt.id !== candidate?.id && (
                    <button
                      disabled={dirty || pending}
                      onClick={() => choose(attempt.id, true, attempt.suggestion)}
                    >
                      Use this earlier suggestion
                    </button>
                  )}
                </div>
              ))}
            </details>
          )}
          <p role="status">{notice}</p>
          {notice && <button onClick={() => void session.refresh()}>Check saved workspace</button>}
        </section>
      </Comparison>
    </>
  );
}

function OriginPanel({
  workspace,
  origin,
  onStart,
  onOpen,
  onList,
}: {
  workspace: Workspace;
  origin: RepurposeOrigin;
  onStart: () => void;
  onOpen: (setId: string) => void;
  onList: () => void;
}) {
  const parent = origin.kind === 'source' ? null : setForPiece(workspace, origin.pieceId);
  const body = repurposeOriginal(workspace, origin);
  const description = describeOrigin(workspace, origin);
  return (
    <>
      <button className="text-button" onClick={onList}>
        ← All sets
      </button>
      <div className="content-heading">
        <div>
          <p className="content-kicker">{description.kindLabel}</p>
          <h1>{description.title}</h1>
          <p>
            {description.detail} · revision {description.revisionId.slice(0, 8)}
          </p>
        </div>
        <div className="button-row">
          {body && (
            <button className="primary" onClick={onStart}>
              Repurpose from this version
            </button>
          )}
        </div>
      </div>
      {body ? (
        <>
          <p>This version is read-only. Repurposing never edits, approves or republishes it.</p>
          <OriginalEditor body={body} firstSegment={origin.range?.segment ?? 0} onRange={() => {}} />
          <p>{rangeSummary(origin.range, origin.kind)}</p>
          <OriginEvidence workspace={workspace} origin={origin} />
        </>
      ) : (
        <p role="alert">This version is no longer available in the workspace.</p>
      )}
      {parent && (
        <button onClick={() => onOpen(parent.id)}>
          Repurposed from {describeOrigin(workspace, parent.origin).title}
        </button>
      )}
      <DirectAdaptations workspace={workspace} origin={origin} onOpen={onOpen} />
    </>
  );
}
