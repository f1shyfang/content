import type { Body, RepurposeOrigin, RepurposeSet, Workspace } from '../../../shared/schemas/content';
import { currentApproval } from './model';
import { repurposeOriginal, repurposeStale } from '../../../shared/schemas/content';

export type Treatment = RepurposeSet['value']['treatment'];
export type RepurposeValue = RepurposeSet['value'];
export type TargetChannel = Body['channel'];
export type SelectionRange = NonNullable<RepurposeOrigin['range']>;
export type SetStatus = 'Editable' | 'Created' | 'Dismissed' | 'Stale';

export const nameLimit = 500;
export const directionLimit = 2000;
export const segmentStorageLimit = 16000;
export const segmentMaximum = 100;

export const treatmentOrder: readonly Treatment[] = ['adapt', 'angle', 'explain', 'followUp'];
export const treatmentCopy: Record<Treatment, { label: string; instruction: string }> = {
  adapt: {
    label: 'Adapt for another channel',
    instruction: 'Keep the central takeaway and qualifications. Rebuild the structure for the selected format.',
  },
  angle: {
    label: 'Try another angle',
    instruction:
      'Name the audience or perspective. Change the argument or opening without inventing personal experience.',
  },
  explain: {
    label: 'Explain one point',
    instruction: 'Focus on one detail and give enough context for the result to stand alone.',
  },
  followUp: {
    label: 'Write a follow-up',
    instruction: 'Explore an unanswered question or a next step. Label hypotheses and avoid invented reactions.',
  },
};

export function segmentLimit(channel: TargetChannel): number {
  return channel === 'x' ? 280 : 3000;
}
export function length(value: string): number {
  return [...value].length;
}
export function blankBody(channel: TargetChannel): Body {
  return { channel, segments: [''] };
}

// LinkedIn to X keeps one editable segment for the writer to split. X to LinkedIn joins posts with a blank line and no invented numbering.
export function convertBody(body: Body, channel: TargetChannel): Body {
  if (body.channel === channel) return { channel, segments: [...body.segments] };
  return { channel, segments: [body.segments.join('\n\n')] };
}

export function bodyBlockers(body: Body): string[] {
  const blockers: string[] = [];
  if (body.channel === 'linkedin' && body.segments.length !== 1) blockers.push('A LinkedIn draft is one post.');
  if (body.segments.length < 1 || body.segments.length > segmentMaximum)
    blockers.push('An output needs one to 100 segments.');
  if (body.segments.some((segment) => !segment.trim())) blockers.push('Every segment needs text.');
  if (body.segments.some((segment) => segment.length > segmentStorageLimit))
    blockers.push(
      'A segment exceeds the 16,000 character storage bound. Shorten it or start from a smaller selection.',
    );
  return blockers;
}
export function bodyWarnings(body: Body): string[] {
  const limit = segmentLimit(body.channel);
  return body.segments
    .map((segment, index) => ({ segment, index }))
    .filter((item) => length(item.segment) > limit)
    .map(
      (item) =>
        `${body.channel === 'x' ? `Post ${item.index + 1}` : 'The draft'} is ${length(item.segment) - limit} ${length(item.segment) - limit === 1 ? 'character' : 'characters'} over the ${limit} character app check. Approval stays blocked until it is shorter.`,
    );
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

export function rangeValid(value: string, range: SelectionRange | null): boolean {
  if (!range) return true;
  const { start, end } = range;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > value.length)
    return false;
  if (start > 0 && isLowSurrogate(value.charCodeAt(start)) && isHighSurrogate(value.charCodeAt(start - 1)))
    return false;
  if (end < value.length && isHighSurrogate(value.charCodeAt(end - 1)) && isLowSurrogate(value.charCodeAt(end)))
    return false;
  return true;
}
export function rangeSummary(range: SelectionRange | null, kind?: RepurposeOrigin['kind']): string {
  if (!range) return 'The whole version';
  const location = kind === 'source' ? 'Source' : 'Post ' + (range.segment + 1);
  return `${location} · offsets ${range.start}–${range.end} (end excluded)`;
}
export function withRange(origin: RepurposeOrigin, range: SelectionRange | null): RepurposeOrigin {
  if (origin.kind === 'piece')
    return { kind: 'piece', pieceId: origin.pieceId, revisionId: origin.revisionId, range };
  if (origin.kind === 'publication')
    return {
      kind: 'publication',
      publicationId: origin.publicationId,
      pieceId: origin.pieceId,
      revisionId: origin.revisionId,
      range,
    };
  return { kind: 'source', sourceId: origin.sourceId, revisionId: origin.revisionId, range };
}
export function originKey(origin: RepurposeOrigin): string {
  if (origin.kind === 'piece') return `piece:${origin.pieceId}:${origin.revisionId}`;
  if (origin.kind === 'publication') return `publication:${origin.publicationId}:${origin.revisionId}`;
  return `source:${origin.sourceId}:${origin.revisionId}`;
}

export type OriginDescription = { title: string; detail: string; kindLabel: string; revisionId: string };
export function describeOrigin(workspace: Workspace, origin: RepurposeOrigin): OriginDescription {
  if (origin.kind === 'piece') {
    const piece = workspace.pieces.find((item) => item.id === origin.pieceId);
    const revision = workspace.pieceRevisions.find((item) => item.id === origin.revisionId);
    return {
      title: piece?.name ?? 'Saved piece',
      detail: revision ? `Saved revision from ${new Date(revision.createdAt).toLocaleString()}` : 'Saved revision',
      kindLabel: 'Saved piece',
      revisionId: origin.revisionId,
    };
  }
  if (origin.kind === 'publication') {
    const publication = workspace.publications.find((item) => item.id === origin.publicationId);
    const piece = workspace.pieces.find((item) => item.id === origin.pieceId);
    const revision = workspace.pieceRevisions.find((item) => item.id === publication?.revisionId);
    return {
      title: piece?.name ?? 'Recorded publication',
      detail: publication
        ? `Published ${publication.publishedAt} · recorded from ${new Date(revision?.createdAt ?? publication.recordedAt).toLocaleString()}`
        : 'Recorded publication',
      kindLabel: 'Recorded publication',
      revisionId: origin.revisionId,
    };
  }
  const revision = workspace.sourceRevisions.find((item) => item.id === origin.revisionId);
  return {
    title: revision?.title ?? 'Linked source',
    detail: revision
      ? `${revision.kind} · saved ${new Date(revision.createdAt).toLocaleString()}`
      : 'Linked source',
    kindLabel: 'Linked source',
    revisionId: origin.revisionId,
  };
}
export function currentRevisionId(workspace: Workspace, origin: RepurposeOrigin): string | null {
  if (origin.kind === 'source')
    return workspace.sources.find((item) => item.id === origin.sourceId)?.revisionId ?? null;
  return workspace.pieces.find((item) => item.id === origin.pieceId)?.revisionId ?? null;
}
export function defaultTarget(
  workspace: Workspace,
  origin: RepurposeOrigin,
  preferred: TargetChannel | undefined,
): TargetChannel {
  if (origin.kind === 'source') return preferred ?? 'linkedin';
  return repurposeOriginal(workspace, origin)?.channel === 'x' ? 'linkedin' : 'x';
}
export function defaultName(workspace: Workspace, origin: RepurposeOrigin, target: TargetChannel): string {
  const title = describeOrigin(workspace, origin).title.trim() || 'Untitled';
  return `${title.slice(0, 460)} · ${target === 'x' ? 'X thread' : 'LinkedIn post'}`;
}

export type OriginOption = { origin: RepurposeOrigin; group: string; title: string; detail: string };
export function originOptions(workspace: Workspace, projectId: string): OriginOption[] {
  const project = workspace.projects.find((item) => item.id === projectId);
  const options: OriginOption[] = [];
  for (const piece of workspace.pieces.filter((item) => item.projectId === projectId))
    options.push({
      origin: { kind: 'piece', pieceId: piece.id, revisionId: piece.revisionId, range: null },
      group: 'Saved pieces',
      title: piece.name,
      detail: 'Current saved revision',
    });
  for (const publication of workspace.publications) {
    const piece = workspace.pieces.find((item) => item.id === publication.pieceId && item.projectId === projectId);
    if (piece)
      options.push({
        origin: {
          kind: 'publication',
          publicationId: publication.id,
          pieceId: publication.pieceId,
          revisionId: publication.revisionId,
          range: null,
        },
        group: 'Recorded publications',
        title: piece.name,
        detail: `Published ${publication.publishedAt} · recorded revision`,
      });
  }
  for (const sourceId of project?.sourceIds ?? []) {
    const source = workspace.sources.find((item) => item.id === sourceId);
    const revision = workspace.sourceRevisions.find((item) => item.id === source?.revisionId);
    if (source && revision)
      options.push({
        origin: { kind: 'source', sourceId: source.id, revisionId: revision.id, range: null },
        group: 'Project sources',
        title: revision.title,
        detail: `${revision.kind} · current revision`,
      });
  }
  return options;
}

export function sets(workspace: Workspace): RepurposeSet[] {
  return workspace.repurposeSets ?? [];
}
export function projectSets(workspace: Workspace, projectId: string): RepurposeSet[] {
  return sets(workspace)
    .filter((item) => item.projectId === projectId)
    .slice()
    .sort((left, right) => {
      const leftOpen = !left.receipt && !left.dismissed ? 0 : 1;
      const rightOpen = !right.receipt && !right.dismissed ? 0 : 1;
      return leftOpen === rightOpen ? right.updatedAt.localeCompare(left.updatedAt) : leftOpen - rightOpen;
    });
}
export function setStatus(stale: string, set: RepurposeSet): SetStatus {
  if (set.receipt) return 'Created';
  if (set.dismissed) return 'Dismissed';
  return stale ? 'Stale' : 'Editable';
}

export function adaptationStatus(workspace: Workspace, set: RepurposeSet): string {
  const child = workspace.pieces.find((piece) => piece.id === set.receipt?.pieceId);
  if (!child) return set.assistance ? rowPhaseCopy[rowPhase(workspace, set)] : setStatus(repurposeStale(workspace, set), set);
  if (workspace.publications.some((p) => p.pieceId === child.id && p.revisionId === child.revisionId))
    return 'Published';
  return currentApproval(workspace, child) ? 'Approved' : 'Draft';
}

export function setForPiece(workspace: Workspace, pieceId: string): RepurposeSet | null {
  return sets(workspace).find((item) => item.receipt?.pieceId === pieceId) ?? null;
}
export function adaptationsForPiece(workspace: Workspace, pieceId: string): RepurposeSet[] {
  return sets(workspace).filter(
    (item) =>
      (item.origin.kind === 'piece' && item.origin.pieceId === pieceId) ||
      (item.origin.kind === 'publication' && item.origin.pieceId === pieceId),
  );
}
export function adaptationsForSource(workspace: Workspace, sourceId: string): RepurposeSet[] {
  return sets(workspace).filter((item) => item.origin.kind === 'source' && item.origin.sourceId === sourceId);
}
export function adaptationsFor(workspace: Workspace, origin: RepurposeOrigin): RepurposeSet[] {
  const key = originKey(origin);
  return sets(workspace).filter((item) => originKey(item.origin) === key);
}
export function duplicateLabels(
  workspace: Pick<Workspace, 'repurposeSets' | 'sourceRevisions' | 'pieces' | 'pieceRevisions'>,
  ids: string[],
): string[] {
  return ids.map((id) => {
    const sibling = workspace.repurposeSets?.find((row) => row.id === id);
    if (sibling) return 'Output “' + sibling.value.name + '”';
    const source = workspace.sourceRevisions.find((item) => item.id === id);
    if (source) return `Source “${source.title}” · revision ${id.slice(0, 8)}`;
    const revision = workspace.pieceRevisions.find((item) => item.id === id);
    const owner = workspace.pieces.find((item) => item.id === revision?.pieceId);
    return owner ? `“${owner.name}” · revision ${id.slice(0, 8)}` : 'A piece in this project';
  });
}
export function bodySummary(body: Body): string {
  const segments = body.segments.length;
  return `${body.channel === 'x' ? 'X thread' : 'LinkedIn post'} · ${segments} ${segments === 1 ? 'segment' : 'segments'} · ${length(body.segments.join(''))} characters`;
}

// Textareas normalize CR and CRLF. Stored ranges always address the immutable text.
export function savedOffset(text: string, displayed: number): number {
  let offset = 0;
  for (let i = 0; i < displayed && offset < text.length; i++) {
    if (text[offset] === '\r' && text[offset + 1] === '\n') offset++;
    offset++;
  }
  return offset;
}

export function selectedPassages(revision: Workspace['sourceRevisions'][number], range: SelectionRange | null) {
  let offset = 0;
  const passages =
    revision.imported?.passages.map((p, index) => {
      const start = offset,
        end = start + p.text.length;
      offset = end + 2;
      const location =
        p.page !== null
          ? 'Page ' + p.page
          : p.startSeconds !== null
            ? p.startSeconds + '–' + p.endSeconds + ' s'
            : 'Passage ' + (index + 1);
      return {
        id: p.id,
        start,
        end,
        label: [location, p.speaker, p.uncertain ? 'Uncertain' : ''].filter(Boolean).join(' · '),
      };
    }) ??
    revision.web?.passages.map((p) => ({ ...p, label: 'Web passage ' + (p.ordinal + 1) })) ??
    [];
  return passages.flatMap((p) => {
    const start = Math.max(p.start, range?.start ?? 0),
      end = Math.min(p.end, range?.end ?? revision.text.length);
    return start < end ? [{ id: p.id, label: p.label, start, end, text: revision.text.slice(start, end) }] : [];
  });
}

// A saved excerpt uses local offsets. Its immediate parent uses the original
// revision's coordinates, even when the selected phrase occurs more than once.
export function sourceParent(saved: Workspace['sourceRevisions'][number], range: SelectionRange | null) {
  const parent = saved.web?.parent ?? saved.excerptOf;
  const selection = parent ?? saved.provenance?.selection;
  const revisionId = parent?.sourceRevisionId ?? saved.provenance?.sourceRevisionId;
  if (!revisionId) return null;
  const offsets = selection
    ? {
        start: selection.start + (range?.start ?? 0),
        end: selection.start + (range?.end ?? saved.text.length),
      }
    : null;
  return { revisionId, offsets };
}


// E15-B assisted adaptation. Main owns the durable attempt lifecycle; these helpers
// only read the acknowledged set so the Renderer can label a row and gate actions.
export type Attempt = NonNullable<RepurposeSet['attempts']>[number];
export type Assistance = NonNullable<RepurposeSet['assistance']>;
export type EvidenceItem = Assistance['evidence'][number];

export function attempts(set: RepurposeSet): Attempt[] {
  return (set.attempts ?? []).slice().reverse();
}
export function attemptById(set: RepurposeSet, id: string | null): Attempt | null {
  return id ? ((set.attempts ?? []).find((item) => item.id === id) ?? null) : null;
}
export function latestAttempt(set: RepurposeSet): Attempt | null {
  return set.attempts?.at(-1) ?? null;
}
export function runningAttempt(set: RepurposeSet): Attempt | null {
  return (set.attempts ?? []).find((item) => item.status === 'running') ?? null;
}
export function candidateAttempt(set: RepurposeSet): Attempt | null {
  return attemptById(set, set.assistance?.candidateId ?? null);
}
export function pendingAttempt(set: RepurposeSet): Attempt | null {
  return attemptById(set, set.assistance?.pendingId ?? null);
}

export const attemptFailureCopy: Record<NonNullable<Attempt['failure']>, string> = {
  unavailable: 'The AI service was unavailable.',
  timeout: 'The request did not finish in time.',
  grounding: 'The draft failed the evidence check.',
  limit: 'The request reached an app limit.',
};
export const attemptStatusCopy: Record<Attempt['status'], string> = {
  queued: 'Queued',
  running: 'Generating',
  stopped: 'Stopped',
  failed: 'Failed',
  interrupted: 'Interrupted',
  stale: 'Out of date',
  ready: 'Ready to review',
};

export type RowPhase =
  | 'created'
  | 'dismissed'
  | 'running'
  | 'pending'
  | 'ready'
  | 'failed'
  | 'stopped'
  | 'interrupted'
  | 'stale'
  | 'editable';
export const rowPhaseCopy: Record<RowPhase, string> = {
  created: 'Draft created',
  dismissed: 'Dismissed',
  running: 'Generating',
  pending: 'Ready to compare',
  ready: 'Ready to edit',
  failed: 'Failed',
  stopped: 'Stopped',
  interrupted: 'Interrupted',
  stale: 'Out of date',
  editable: 'Editable',
};

// A suggestion, a stop or an interruption never edits the saved output by itself.
export function rowPhase(workspace: Workspace, set: RepurposeSet): RowPhase {
  if (set.receipt) return 'created';
  if (set.dismissed) return 'dismissed';
  if (runningAttempt(set)) return 'running';
  if (pendingAttempt(set)) return 'pending';
  if (!set.assistance) return 'editable';
  const latest = latestAttempt(set);
  if (repurposeStale(workspace, set)) return 'stale';
  if (latest?.writingRevoked) return 'stopped';
  if (latest?.status === 'stale') return 'stale';
  if (latest?.status === 'failed') return 'failed';
  if (latest?.status === 'stopped') return 'stopped';
  if (latest?.status === 'interrupted') return 'interrupted';
  if (latest?.status === 'ready') return candidateAttempt(set) ? 'ready' : 'editable';
  if (!latest) return 'editable';
  return 'failed';
}

// Only a fresh, acknowledged decision can move a row after a failed or stopped result.
export function mayRetry(phase: RowPhase): boolean {
  return (
    phase === 'ready' ||
    phase === 'editable' ||
    phase === 'failed' ||
    phase === 'stopped' ||
    phase === 'interrupted'
  );
}

export type EvidenceOption = {
  key: string;
  sourceId: string;
  revisionId: string;
  title: string;
  detail: string;
  text: string;
  limitation: string;
  note: string;
  available: boolean;
  context: boolean;
  pinned: boolean;
};

export function revisionLimitation(revision: Workspace['sourceRevisions'][number]): string {
  const parts: string[] = [];
  if (revision.imported)
    parts.push(
      `${revision.imported.coverage} coverage · ${revision.imported.origin}${revision.imported.limitations ? ` · ${revision.imported.limitations}` : ''}`,
    );
  if (revision.web)
    parts.push(
      revision.web.method !== 'retrieved'
        ? (revision.web.method === 'browser' ? 'Browser selection · page not verified' : 'Creator-supplied selection')
        : `${revision.web.coverage === 'partial' ? 'Partial extraction' : 'Extracted article'}${revision.web.limitations ? ` · ${revision.web.limitations}` : ''}`,
    );
  if (revision.provenance) parts.push('Idea snapshot of an earlier source revision');
  return parts.join(' · ');
}

// A source origin supplies its selected range as evidence once. A piece or publication
// origin suggests the sources behind its recorded revision and marks ones since changed.
export function evidenceOptions(
  workspace: Workspace,
  projectId: string,
  origin: RepurposeOrigin,
): EvidenceOption[] {
  const project = workspace.projects.find((item) => item.id === projectId);
  const options: EvidenceOption[] = [];
  const add = (revision: Workspace['sourceRevisions'][number], context: boolean) => {
    if (options.some((item) => item.revisionId === revision.id)) return;
    const linked = project?.sourceIds.includes(revision.sourceId) ?? false;
    const head = workspace.sources.find((item) => item.id === revision.sourceId)?.revisionId;
    const available = linked && head === revision.id && !!revision.text.trim();
    const note = !linked
      ? 'No longer linked to this project.'
      : head === revision.id
        ? ''
        : 'A newer revision exists. Evidence uses current revisions only.';
    options.push({
      key: revision.id,
      sourceId: revision.sourceId,
      revisionId: revision.id,
      title: revision.title,
      detail: `${revision.kind} · saved ${new Date(revision.createdAt).toLocaleString()}`,
      text: revision.text,
      limitation: revisionLimitation(revision),
      note,
      available,
      context,
      pinned: false,
    });
  };
  if (origin.kind === 'source') {
    const revision = workspace.sourceRevisions.find(
      (item) => item.id === origin.revisionId && item.sourceId === origin.sourceId,
    );
    if (revision) add(revision, true);
    const pinned = options[0];
    if (pinned)
      options[0] = {
        ...pinned,
        pinned: true,
        note: 'The starting selection. It is always evidence for this set, with the same range.',
      };
    for (const sourceId of project?.sourceIds ?? []) {
      const head = workspace.sources.find((item) => item.id === sourceId)?.revisionId;
      const current = workspace.sourceRevisions.find((item) => item.id === head);
      if (current) add(current, false);
    }
    return options;
  }
  const revision = workspace.pieceRevisions.find((item) => item.id === origin.revisionId);
  for (const sourceRevisionId of revision?.context.sourceRevisionIds ?? []) {
    const saved = workspace.sourceRevisions.find((item) => item.id === sourceRevisionId);
    if (saved) add(saved, true);
  }
  for (const sourceId of project?.sourceIds ?? []) {
    const head = workspace.sources.find((item) => item.id === sourceId)?.revisionId;
    const current = workspace.sourceRevisions.find((item) => item.id === head);
    if (current) add(current, false);
  }
  return options;
}

export function pinnedEvidence(origin: RepurposeOrigin): EvidenceItem | null {
  return origin.kind === 'source'
    ? { sourceId: origin.sourceId, revisionId: origin.revisionId, range: origin.range }
    : null;
}
export function defaultEvidence(workspace: Workspace, projectId: string, origin: RepurposeOrigin): EvidenceItem[] {
  const pinned = pinnedEvidence(origin);
  if (pinned) return [pinned];
  return evidenceOptions(workspace, projectId, origin)
    .filter((option) => option.context && option.available)
    .map((option) => ({ sourceId: option.sourceId, revisionId: option.revisionId, range: null }));
}
export function evidenceProblem(workspace: Workspace, projectId: string, evidence: EvidenceItem[]): string {
  if (evidence.length === 0)
    return 'Add at least one current project source as evidence, or write the draft yourself.';
  const project = workspace.projects.find((item) => item.id === projectId);
  for (const item of evidence) {
    if (!project?.sourceIds.includes(item.sourceId))
      return 'A selected source was unlinked. Remove it or choose a current source.';
    const revision = workspace.sourceRevisions.find(
      (entry) => entry.id === item.revisionId && entry.sourceId === item.sourceId,
    );
    if (
      !revision ||
      !revision.text.trim() ||
      !workspace.sources.some((source) => source.id === item.sourceId && source.revisionId === item.revisionId)
    )
      return 'A selected source changed or is empty. Review your selection again.';
    if (
      item.range &&
      (!rangeValid(revision.text, item.range) || !revision.text.slice(item.range.start, item.range.end).trim())
    )
      return 'A selected excerpt is empty, malformed or splits a character.';
  }
  return '';
}
export function effectiveBrand(workspace: Workspace, projectId: string): Workspace['brand'] {
  const project = workspace.projects.find((item) => item.id === projectId);
  return project?.brand ?? workspace.brand;
}
export function evidenceSummary(evidence: EvidenceItem[]): string {
  const count = evidence.length;
  return `${count} ${count === 1 ? 'source' : 'sources'} selected`;
}
