import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type * as s from '../../../shared/schemas/content';
import type {
  RepurposeAttempt,
  RepurposeSet,
  Request,
  Workspace,
  WritingExample,
  WritingPreview,
  WritingPreference,
  WritingRef,
  WritingSelection,
} from '../../../shared/schemas/content';

type Settings = NonNullable<Workspace['writingSettings']>[number];
type Category = WritingPreference['category'];
type Scope = WritingPreference['scope'];
type Channel = Workspace['requests'][number]['channel'];
type PreviewInput = z.infer<typeof s.previewWritingMemoryInput>;
type SaveInput = z.infer<typeof s.saveWritingPreferenceInput>;
type StateInput = z.infer<typeof s.setWritingPreferenceStateInput>;
type EnabledInput = z.infer<typeof s.setWritingMemoryEnabledInput>;
type ForgetInput = z.infer<typeof s.forgetWritingPreferenceInput>;
type ClearInput = z.infer<typeof s.clearWritingMemoryInput>;
type ImportInput = z.infer<typeof s.importWritingPreferenceInput>;
type StartInput = z.infer<typeof s.startAssistanceInput>;

export const categories: readonly Category[] = [
  'opening',
  'structure',
  'language',
  'formatting',
  'ending',
  'words',
];
export const maxPreferences = 300;
export const maxPerProject = 30;
export const maxRefs = 6;
export const maxInstruction = 240;
export const revokedMessage = 'Writing preferences changed. Review and send again.';

const now = () => new Date().toISOString();
const preferences = (w: Workspace) => w.writingPreferences ?? [];

function requireValue<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('NOT_FOUND');
  return value;
}

function requireProject(w: Workspace, projectId: string, writing = false) {
  const project = w.projects.find((item) => item.id === projectId);
  if (!project || (writing && project.archived)) throw new Error('NOT_FOUND');
  return project;
}

function settingRecord(w: Workspace, projectId: string): Settings | undefined {
  return (w.writingSettings ?? []).find((item) => item.projectId === projectId);
}

function settingVersion(w: Workspace, projectId: string): number {
  return settingRecord(w, projectId)?.version ?? 0;
}

function writeSetting(w: Workspace, projectId: string, enabled: boolean): void {
  const setting = settingRecord(w, projectId);
  if (setting) {
    setting.enabled = enabled;
    setting.version += 1;
    return;
  }
  w.writingSettings = [...(w.writingSettings ?? []), { projectId, enabled, version: 1 }];
}

function advanceSettings(w: Workspace, projectId: string): void {
  writeSetting(w, projectId, settingRecord(w, projectId)?.enabled ?? false);
}

const overlaps = (a: Scope, b: Scope) => a === b || a === 'both' || b === 'both';

const normalized = (instruction: string) =>
  instruction.replace(/[\s\u00a0]+/gu, ' ').trim().toLowerCase();

export function validInstruction(instruction: string): boolean {
  return (
    instruction.length >= 1 &&
    instruction.length <= maxInstruction &&
    instruction === instruction.trim() &&
    !/[\p{Cc}\p{Zl}\p{Zp}\p{Cs}]/u.test(instruction)
  );
}

function reference(w: Workspace, projectId: string, ref: WritingRef): WritingPreference {
  const preference = preferences(w).find(
    (item) => item.id === ref.id && item.projectId === projectId,
  );
  if (!preference) throw new Error('NOT_FOUND');
  if (preference.version !== ref.version) throw new Error('CONFLICT');
  return preference;
}

function validApplication(w: Workspace, proposal: s.Proposal): boolean {
  if (!proposal.resultingRevisionId) return true;
  const change = proposal.appliedChange;
  const piece = w.pieces.find(item => item.id === proposal.appliedId && item.projectId === proposal.target.projectId);
  const result = w.pieceRevisions.find(item => item.id === proposal.resultingRevisionId && item.pieceId === piece?.id);
  const request = w.requests.find(item => item.id === proposal.requestId);
  if (!piece || !result || !change || !request || request.status !== 'completed' || proposal.status !== 'applied' ||
      request.target.projectId !== proposal.target.projectId || request.target.pieceId !== proposal.target.pieceId ||
      request.target.revisionId !== proposal.target.revisionId) return false;
  if (change.kind === 'createPiece') {
    return w.pieceRevisions.find(item => item.pieceId === piece.id)?.id === result.id &&
      sameBody(result.body, change.body);
  }
  const original = w.pieceRevisions.find(item => item.id === proposal.target.revisionId && item.pieceId === piece.id);
  if (proposal.target.pieceId !== piece.id || !original ||
      w.pieceRevisions.slice(w.pieceRevisions.indexOf(original) + 1).find(item => item.pieceId === piece.id)?.id !== result.id) return false;
  if (change.kind === 'piece') return sameBody(result.body, change.body);
  if (change.kind !== 'replaceText') return false;
  const selection = request.selection;
  const segments = [...original.body.segments];
  const segment = segments[change.segment];
  if (!selection || selection.segment !== change.segment || selection.start !== change.start ||
      selection.end !== change.end || selection.text !== change.before || segment === undefined ||
      change.start > change.end || change.end > segment.length || segment.slice(change.start, change.end) !== change.before) return false;
  segments[change.segment] = segment.slice(0, change.start) + change.after + segment.slice(change.end);
  return sameBody(result.body, { channel: original.body.channel, segments });
}

function sameBody(left: s.Body, right: s.Body) {
  return left.channel === right.channel && left.segments.length === right.segments.length &&
    left.segments.every((text, index) => text === right.segments[index]);
}

// An example links saved writing only. The proposal application must have
// produced exactly the recorded revision for this piece, and a recorded pair
// must keep its before-then-after order in the immutable revision history.
export function validExample(w: Workspace, projectId: string, example: WritingExample): boolean {
  return checkExample(w, projectId, example, false);
}

// A historical pointer may outlive its source. Every object that still
// exists must agree with the link, and new links always require the source.
function checkExample(w: Workspace, projectId: string, example: WritingExample, historical: boolean): boolean {
  if ([example.proposalId, example.beforeRevisionId, example.range].filter(Boolean).length !== 1) return false;
  const piece = w.pieces.find(item => item.id === example.pieceId);
  const revision = w.pieceRevisions.find(item => item.id === example.revisionId);
  if (piece && piece.projectId !== projectId) return false;
  if (revision && (!piece || revision.pieceId !== piece.id)) return false;
  if (example.range && example.range.start >= example.range.end) return false;
  if (example.beforeRevisionId) {
    const before = w.pieceRevisions.find(item => item.id === example.beforeRevisionId);
    if (before && (!piece || before.pieceId !== piece.id)) return false;
    if (example.beforeRevisionId === example.revisionId) return false;
    if (!before) return historical;
    if (revision && w.pieceRevisions.indexOf(before) >= w.pieceRevisions.indexOf(revision)) return false;
  }
  if (example.proposalId && !w.proposals.some(item => item.id === example.proposalId)) return historical;
  if (!piece || !revision) return historical && !example.proposalId;
  if (example.proposalId !== undefined) {
    const proposal = w.proposals.find((item) => item.id === example.proposalId);
    if (
      !proposal ||
      proposal.status !== 'applied' ||
      proposal.resultingRevisionId !== revision.id ||
      proposal.appliedId !== piece.id || proposal.target.projectId !== projectId || !validApplication(w, proposal) ||
      proposal.change.kind !== proposal.appliedChange?.kind
    ) return false;
  }
  if (example.range !== undefined) {
    const text = revision.body.segments[example.range.segment];
    if (text === undefined || example.range.start >= example.range.end || example.range.end > text.length ||
        !text.slice(example.range.start, example.range.end).trim() ||
        /[\p{Cs}]/u.test(text.slice(example.range.start, example.range.end))) return false;
  }
  return true;
}

function originOf(example: WritingExample | undefined): WritingPreference['origin'] {
  if (!example) return 'manual';
  if (example.proposalId !== undefined || example.beforeRevisionId !== undefined) return 'edit';
  if (example.range !== undefined) return 'passage';
  return 'manual';
}

// One active preference per category and scope. A channel instruction hides
// the broader both-channel instruction in the same category.
function resolve(
  w: Workspace,
  projectId: string,
  channel: Channel,
): { effective: WritingPreference[]; overridden: WritingPreference[] } {
  const active = preferences(w).filter((item) => item.projectId === projectId && item.active);
  const effective: WritingPreference[] = [];
  const overridden: WritingPreference[] = [];
  for (const category of categories) {
    const matches = active.filter((item) => item.category === category);
    const specific = matches.filter((item) => item.scope === channel);
    const general = matches.filter((item) => item.scope === 'both');
    if (specific.length) {
      effective.push(...specific);
      overridden.push(...general);
    } else if (general.length) {
      effective.push(...general);
    }
  }
  return { effective, overridden };
}

export function previewWritingMemory(w: Workspace, input: PreviewInput): WritingPreview {
  const project = requireProject(w, input.projectId, true);
  if (new Set(input.excluded).size !== input.excluded.length) throw new Error('INVALID_INPUT');
  const settingsVersion = settingVersion(w, project.id);
  const enabled = settingRecord(w, project.id)?.enabled ?? false;
  if (!enabled) return { settingsVersion, enabled, effective: [], overridden: [], selected: [] };
  const { effective, overridden } = resolve(w, project.id, input.channel);
  const excluded = new Set(input.excluded);
  return {
    settingsVersion,
    enabled,
    effective: effective.map((item) => structuredClone(item)),
    overridden: overridden.map((item) => structuredClone(item)),
    selected: effective
      .filter((item) => !excluded.has(item.id))
      .map((item) => ({ id: item.id, version: item.version })),
  };
}

// A stored selection stays current only while every referenced version is an
// active, enabled, winning preference for this project and channel, in send order.
export function writingCurrent(w: Workspace, request: Request): boolean {
  const refs = request.writingRefs ?? [];
  if (!refs.length) return true;
  if (request.writingRevoked || !['draft', 'revise'].includes(request.purpose)) return false;
  if (request.target.pieceId && !w.pieceRevisions.some(item => item.id === request.target.revisionId &&
      item.pieceId === request.target.pieceId && item.body.channel === request.channel)) return false;
  return currentRefs(w, request.target.projectId, request.channel, refs);
}

function currentRefs(w: Workspace, projectId: string, channel: Channel, refs: WritingRef[]) {
  const project = w.projects.find((item) => item.id === projectId);
  if (!project || project.archived) return false;
  if (!(settingRecord(w, project.id)?.enabled ?? false)) return false;
  const { effective } = resolve(w, project.id, channel);
  let position = -1;
  for (const ref of refs) {
    const index = effective.findIndex((item) => item.id === ref.id);
    const preference = index < 0 ? undefined : effective[index];
    if (!preference || preference.version !== ref.version || index <= position) return false;
    position = index;
  }
  return true;
}

export function writingInstructions(w: Workspace, request: Request): string[] {
  if (!writingCurrent(w, request)) throw new Error('CONFLICT');
  return (request.writingRefs ?? []).map((ref) =>
    requireValue(preferences(w).find((item) => item.id === ref.id)).instruction,
  );
}

// An attempt holds its own stored selection. It stays usable only while every
// referenced version is still the active, winning preference for the row's
// destination channel and the project still has memory turned on.
export function attemptWritingCurrent(
  w: Workspace,
  set: RepurposeSet,
  attempt: RepurposeAttempt,
): boolean {
  const refs = attempt.writingRefs ?? [];
  if (!refs.length) return true;
  if (attempt.writingRevoked) return false;
  return currentRefs(w, set.projectId, set.value.body.channel, refs);
}

export function attemptWritingInstructions(
  w: Workspace,
  set: RepurposeSet,
  attempt: RepurposeAttempt,
): string[] {
  if (!attemptWritingCurrent(w, set, attempt)) throw new Error('CONFLICT');
  return (attempt.writingRefs ?? []).map((ref) =>
    requireValue(preferences(w).find((item) => item.id === ref.id)).instruction,
  );
}

// Accepting the selected suggestion under changed preferences needs the creator's
// explicit acknowledgement. Text the creator typed, or a suggestion whose
// instructions are still current, needs none.
export function acceptNeedsWritingAck(w: Workspace, set: RepurposeSet): boolean {
  const candidateId = set.assistance?.candidateId ?? null;
  if (candidateId === null) return false;
  const attempt = (set.attempts ?? []).find((item) => item.id === candidateId);
  if (!attempt || !attempt.suggestion || !sameBody(set.value.body, attempt.suggestion)) return false;
  return !attemptWritingCurrent(w, set, attempt);
}

// The renderer sends its reviewed subset. Main recomputes the resolution and
// rejects duplicates, extras, stale versions, a mismatched project, the wrong
// channel or task. An empty selection never expands to the saved defaults.
function admittedRefs(
  w: Workspace,
  projectId: string,
  channel: Channel,
  purpose: 'draft' | 'revise',
  selection: WritingSelection,
): WritingRef[] {
  if (selection.purpose !== purpose) throw new Error('INVALID_INPUT');
  if (selection.channel !== channel) throw new Error('INVALID_INPUT');
  if (selection.projectId !== projectId) throw new Error('INVALID_INPUT');
  if (new Set(selection.refs.map((ref) => ref.id)).size !== selection.refs.length) throw new Error('INVALID_INPUT');
  const project = requireProject(w, projectId, true);
  if (settingVersion(w, project.id) !== selection.settingsVersion) throw new Error('CONFLICT');
  if (!selection.refs.length) return [];
  if (!(settingRecord(w, project.id)?.enabled ?? false)) throw new Error('CONFLICT');
  const { effective } = resolve(w, project.id, channel);
  let position = -1;
  for (const ref of selection.refs) {
    const index = effective.findIndex((item) => item.id === ref.id);
    const preference = index < 0 ? undefined : effective[index];
    if (!preference) throw new Error('INVALID_INPUT');
    if (preference.version !== ref.version) throw new Error('CONFLICT');
    if (index <= position) throw new Error('INVALID_INPUT');
    position = index;
  }
  return selection.refs.map((ref) => ({ id: ref.id, version: ref.version }));
}

// Memory never joins a chat or angle request.
export function admitWriting(w: Workspace, input: StartInput): WritingRef[] {
  const selection = input.writingSelection;
  if (!selection) return [];
  if (input.expectedAccountEpoch === undefined) throw new Error('INVALID_INPUT');
  const target = w.pieces.find(item => item.id === input.pieceId && item.projectId === input.projectId);
  if ((input.purpose === 'revise' && !target) || (input.pieceId && (!target ||
      !w.pieceRevisions.some(item => item.id === target.revisionId && item.pieceId === target.id && item.body.channel === input.channel)))) throw new Error('INVALID_INPUT');
  if (input.purpose !== 'draft' && input.purpose !== 'revise') throw new Error('INVALID_INPUT');
  return admittedRefs(w, input.projectId, input.channel, input.purpose, selection);
}

// A repurposing row resolves memory for its destination channel, so a LinkedIn
// original adapted to X sends the X instructions. Repurposing only ever generates,
// so an admitted selection always belongs to a draft.
export function admitAttemptWriting(
  w: Workspace,
  projectId: string,
  channel: Channel,
  selection: WritingSelection | undefined,
): WritingRef[] {
  if (!selection) return [];
  return admittedRefs(w, projectId, channel, 'draft', selection);
}

// Invalidate every affected request in one commit. A dispatched request keeps
// its status but is marked revoked; pending or running work fails immediately.
function revoke(w: Workspace, projectId: string, ids: Set<string> | null): void {
  for (const request of w.requests) {
    if (request.target.projectId !== projectId || request.writingRevoked) continue;
    const refs = request.writingRefs ?? [];
    if (!refs.length) continue;
    if (ids && !refs.some((ref) => ids.has(ref.id)) && writingCurrent(w, request)) continue;
    request.writingRevoked = true;
    if (request.status === 'pending' || request.status === 'running') {
      request.status = 'failed';
      request.error = revokedMessage;
    }
  }
  // Terminal rows and accepted drafts are immutable. Only the last attempt
  // can be queued or running. Stop it in the same commit as the preference edit.
  for (const set of w.repurposeSets ?? []) {
    if (set.projectId !== projectId) continue;
    const attempt = set.attempts?.at(-1);
    if (!attempt?.writingRefs?.length || (attempt.status !== 'queued' && attempt.status !== 'running')) continue;
    if (attemptWritingCurrent(w, set, attempt)) continue;
    attempt.writingRevoked = true;
    attempt.status = 'stale';
    attempt.finishedAt = now();
    set.version += 1;
    set.updatedAt = attempt.finishedAt;
  }
}

export function saveWritingPreference(w: Workspace, input: SaveInput, patternExamples?: WritingPreference["patternExamples"]): string | null {
  const project = requireProject(w, input.projectId);
  if (!!input.pattern !== !!patternExamples) throw new Error("INVALID_INPUT");
  if (!validInstruction(input.instruction)) throw new Error('INVALID_INPUT');
  const list = (w.writingPreferences ??= []);
  const existing = input.existing === null ? undefined : reference(w, project.id, input.existing);
  const replaced = input.replace === undefined ? undefined : reference(w, project.id, input.replace);
  if (replaced !== undefined && replaced === existing) throw new Error('INVALID_INPUT');
  const occupied = list.filter(
    (item) =>
      item !== existing &&
      item.active &&
      item.projectId === project.id &&
      existing?.active !== false && item.category === input.category && item.scope === input.scope,
  );
  if (replaced) {
    if (!occupied.includes(replaced)) throw new Error('CONFLICT');
  } else if (occupied.length) throw new Error('CONFLICT');
  if (input.example && !validExample(w, project.id, input.example)) throw new Error('INVALID_INPUT');
  if (list.some(
    (item) =>
      item !== existing &&
      item !== replaced &&
      item.projectId === project.id &&
      overlaps(item.scope, input.scope) &&
      normalized(item.instruction) === normalized(input.instruction),
  )) throw new Error('CONFLICT');
  if (!existing && !replaced) {
    if (
      list.length >= maxPreferences ||
      list.filter((item) => item.projectId === project.id).length >= maxPerProject
    ) throw new Error('LIMIT_EXCEEDED');
  }
  const at = now();
  const id = existing?.id ?? randomUUID();
  if (existing) {
    existing.category = input.category;
    existing.scope = input.scope;
    existing.instruction = input.instruction;
    if (input.example) {
      delete existing.patternExamples;
      existing.example = structuredClone(input.example);
      existing.origin = originOf(input.example);
    }
    existing.version += 1;
    existing.updatedAt = at;
  } else {
    list.push({
      id,
      projectId: project.id,
      version: 1,
      category: input.category,
      scope: input.scope,
      instruction: input.instruction,
      active: true,
      origin: patternExamples ? "pattern" : originOf(input.example),
      ...(patternExamples ? { patternExamples } : {}),
      ...(input.example ? { example: structuredClone(input.example) } : {}),
      createdAt: at,
      updatedAt: at,
    });
  }
  if (replaced) w.writingPreferences = list.filter((item) => item !== replaced);
  advanceSettings(w, project.id);
  revoke(w, project.id, new Set([id, ...(replaced ? [replaced.id] : [])]));
  return id;
}

export function setWritingPreferenceState(w: Workspace, input: StateInput): string | null {
  const project = requireProject(w, input.projectId);
  const preference = reference(w, project.id, input.preference);
  if (preference.active === input.active) return null;
  if (!input.active) {
    if (input.replace !== undefined) throw new Error('INVALID_INPUT');
    preference.active = false;
    preference.version += 1;
    preference.updatedAt = now();
    advanceSettings(w, project.id);
    revoke(w, project.id, new Set([preference.id]));
    return preference.id;
  }
  const replaced = input.replace === undefined ? undefined : reference(w, project.id, input.replace);
  if (replaced === preference) throw new Error('INVALID_INPUT');
  const occupied = preferences(w).filter(
    (item) =>
      item !== preference &&
      item.active &&
      item.projectId === project.id &&
      item.category === preference.category && item.scope === preference.scope,
  );
  if (replaced) {
    if (!occupied.includes(replaced)) throw new Error('CONFLICT');
  } else if (occupied.length) throw new Error('CONFLICT');
  if (preferences(w).some(
    (item) =>
      item !== preference &&
      item !== replaced &&
      item.projectId === project.id &&
      overlaps(item.scope, preference.scope) &&
      normalized(item.instruction) === normalized(preference.instruction),
  )) throw new Error('CONFLICT');
  preference.active = true;
  preference.version += 1;
  preference.updatedAt = now();
  if (replaced) w.writingPreferences = preferences(w).filter((item) => item !== replaced);
  advanceSettings(w, project.id);
  revoke(w, project.id, new Set([preference.id, ...(replaced ? [replaced.id] : [])]));
  return preference.id;
}

export function setWritingMemoryEnabled(w: Workspace, input: EnabledInput): string | null {
  const project = requireProject(w, input.projectId);
  const setting = settingRecord(w, project.id);
  if (!setting) {
    if (input.settingsVersion !== 0) throw new Error('CONFLICT');
    if (!input.enabled) return null;
    w.writingSettings = [...(w.writingSettings ?? []), { projectId: project.id, enabled: true, version: 1 }];
    return null;
  }
  if (setting.version !== input.settingsVersion) throw new Error('CONFLICT');
  if (setting.enabled === input.enabled) return null;
  setting.enabled = input.enabled;
  setting.version += 1;
  if (!setting.enabled) revoke(w, project.id, null);
  return null;
}

export function forgetWritingPreference(w: Workspace, input: ForgetInput): string | null {
  const project = requireProject(w, input.projectId);
  const preference = reference(w, project.id, input.preference);
  w.writingPreferences = preferences(w).filter((item) => item !== preference);
  advanceSettings(w, project.id);
  revoke(w, project.id, new Set([preference.id]));
  return preference.id;
}

export function clearWritingMemory(w: Workspace, input: ClearInput): string | null {
  const project = requireProject(w, input.projectId);
  const setting = settingRecord(w, project.id);
  if (settingVersion(w, project.id) !== input.settingsVersion) throw new Error('CONFLICT');
  const owned = preferences(w).filter((item) => item.projectId === project.id);
  if (owned.length !== input.count) throw new Error('CONFLICT');
  if (!owned.length && !setting) return null;
  if (owned.length) w.writingPreferences = preferences(w).filter((item) => item.projectId !== project.id);
  writeSetting(w, project.id, false);
  revoke(w, project.id, null);
  return null;
}

// Import copies one reviewed instruction into another active project of the
// same workspace. Only the text, category and the creator's chosen scope
// travel. The copy starts paused, carries no example pointer or source
// identity, and is independent of the record it came from.
export function importWritingPreference(w: Workspace, input: ImportInput): string | null {
  const project = requireProject(w, input.projectId, true);
  const source = requireProject(w, input.sourceProjectId, true);
  if (source.id === project.id) throw new Error('INVALID_INPUT');
  const original = reference(w, source.id, input.preference);
  const list = (w.writingPreferences ??= []);
  if (list.some(
    (item) =>
      item.projectId === project.id &&
      overlaps(item.scope, input.scope) &&
      normalized(item.instruction) === normalized(original.instruction),
  )) throw new Error('CONFLICT');
  if (
    list.length >= maxPreferences ||
    list.filter((item) => item.projectId === project.id).length >= maxPerProject
  ) throw new Error('LIMIT_EXCEEDED');
  const at = now();
  const id = randomUUID();
  list.push({
    id,
    projectId: project.id,
    version: 1,
    category: original.category,
    scope: input.scope,
    instruction: original.instruction,
    active: false,
    origin: 'manual',
    createdAt: at,
    updatedAt: at,
  });
  advanceSettings(w, project.id);
  return id;
}

export function validWritingMemory(w: Workspace): boolean {
  const settings = w.writingSettings ?? [];
  const list = w.writingPreferences ?? [];
  if (settings.length > 100 || list.length > maxPreferences) return false;
  if (new Set(settings.map((item) => item.projectId)).size !== settings.length) return false;
  if (new Set(list.map((item) => item.id)).size !== list.length) return false;
  const projects = new Set(w.projects.map((item) => item.id));
  if (settings.some((item) => !projects.has(item.projectId))) return false;
  const counts = new Map<string, number>();
  for (const preference of list) {
    if (!settingRecord(w, preference.projectId) || preference.origin !== (preference.patternExamples ? "pattern" : originOf(preference.example)) || !validInstruction(preference.instruction)) return false;
    const count = (counts.get(preference.projectId) ?? 0) + 1;
    counts.set(preference.projectId, count);
    if (count > maxPerProject) return false;
    if (preference.patternExamples) {
      const pointers = preference.patternExamples;
      if (preference.example || new Set(pointers.map(item => item.pieceId)).size !== pointers.length) return false;
      for (const { pieceId, revisionId, proposalId, approvalId } of pointers) {
        if (!!proposalId === !!approvalId) return false;
        if (proposalId) {
          if (!checkExample(w, preference.projectId, { pieceId, revisionId, proposalId }, true)) return false;
        } else {
          const piece = w.pieces.find(item => item.id === pieceId);
          const revision = w.pieceRevisions.find(item => item.id === revisionId);
          const approval = w.approvals.find(item => item.id === approvalId);
          if (piece && piece.projectId !== preference.projectId) return false;
          if (revision && (!piece || revision.pieceId !== pieceId)) return false;
          if (approval && (!revision || approval.pieceId !== pieceId || approval.revisionId !== revisionId)) return false;
        }
      }
    }
    if (preference.createdAt > preference.updatedAt) return false;
    if (preference.example && !checkExample(w, preference.projectId, preference.example, true)) return false;
  }
  for (const [index, preference] of list.entries()) {
    for (const other of list.slice(index + 1)) {
      if (preference.projectId !== other.projectId) continue;
      if (
        preference.active &&
        other.active &&
        preference.category === other.category &&
        preference.scope === other.scope
      ) return false;
      if (
        overlaps(preference.scope, other.scope) &&
        normalized(preference.instruction) === normalized(other.instruction)
      ) return false;
    }
  }
  if (!w.proposals.every(proposal => validApplication(w, proposal))) return false;
  // Stored references are identities and versions only. A record may outlive its
  // preference, so an unavailable reference stays readable; a foreign project or
  // a future version does not.
  const referenced = (refs: WritingRef[], projectId: string) =>
    refs.length <= maxRefs &&
    new Set(refs.map((ref) => ref.id)).size === refs.length &&
    projects.has(projectId) &&
    refs.every(ref => {
      const current = list.find(item => item.id === ref.id);
      return !current || (current.projectId === projectId && current.version >= ref.version);
    });
  return (
    w.requests.every((request) => {
      const refs = request.writingRefs ?? [];
      return (
        !refs.length ||
        (['draft', 'revise'].includes(request.purpose) &&
          referenced(refs, request.target.projectId))
      );
    }) &&
    (w.repurposeSets ?? []).every((set) =>
      (set.attempts ?? []).every((attempt) => {
        const refs = attempt.writingRefs ?? [];
        return !refs.length || referenced(refs, set.projectId);
      }),
    )
  );
}
