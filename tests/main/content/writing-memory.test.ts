import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { workspace as workspaceSchema } from '../../../src/shared/schemas/content';
import type { Workspace, WritingPreference, WritingRef } from '../../../src/shared/schemas/content';
import {
  admitWriting,
  clearWritingMemory,
  forgetWritingPreference,
  maxPerProject,
  maxPreferences,
  previewWritingMemory,
  revokedMessage,
  saveWritingPreference,
  setWritingMemoryEnabled,
  setWritingPreferenceState,
  validWritingMemory,
  writingCurrent,
  writingInstructions,
  validExample,
} from '../../../src/electron-main/features/content/writing-memory';

type W = Workspace;
type Preference = WritingPreference;
type Req = W['requests'][number];

const at = '2026-12-16T10:00:00.000Z';
const later = '2026-12-16T11:30:00.000Z';
const brand = { name: '', description: '', audience: '', tone: '', examples: '', avoid: '' };
const emptyBrief = {
  audience: '', purpose: '', takeaway: '', angle: '', tone: '', supportingMaterial: '',
  desiredAction: '', excerpt: '', interpretation: '', payoff: '',
};

type Fixture = {
  w: W;
  projectId: string;
  briefId: string;
  pieceId: string;
  revisionId: string;
};

function fixture(name = 'Launch'): Fixture {
  const projectId = randomUUID();
  const briefId = randomUUID();
  const pieceId = randomUUID();
  const revisionId = randomUUID();
  const w: W = {
    schemaVersion: 1,
    revision: 1,
    brand,
    projects: [{
      id: projectId, name, archived: false, sourceIds: [], briefRevisionId: briefId,
      createdAt: at, updatedAt: at,
    }],
    sources: [],
    sourceRevisions: [],
    briefs: [{ id: briefId, projectId, value: emptyBrief, sourceRevisionIds: [], createdAt: at }],
    pieces: [{ id: pieceId, projectId, name: 'Post', revisionId }],
    pieceRevisions: [{
      id: revisionId, pieceId, body: { channel: 'linkedin', segments: ['Our trial lasted six weeks.'] },
      context: { briefRevisionId: briefId, sourceRevisionIds: [] }, createdAt: at,
    }],
    reviews: [],
    approvals: [],
    publications: [],
    learnings: [],
    requests: [],
    proposals: [],
    messages: [],
    deliveries: [],
  };
  return { w, projectId, briefId, pieceId, revisionId };
}

function addProject(w: W, name: string): string {
  const projectId = randomUUID();
  const briefId = randomUUID();
  w.projects.push({
    id: projectId, name, archived: false, sourceIds: [], briefRevisionId: briefId,
    createdAt: at, updatedAt: at,
  });
  w.briefs.push({ id: briefId, projectId, value: emptyBrief, sourceRevisionIds: [], createdAt: at });
  return projectId;
}

function addRevision(w: W, pieceId: string, text: string): string {
  const id = randomUUID();
  w.pieceRevisions.push({
    id, pieceId, body: { channel: 'linkedin', segments: [text] },
    context: { briefRevisionId: w.briefs[0]!.id, sourceRevisionIds: [] }, createdAt: at,
  });
  w.pieces.find((piece) => piece.id === pieceId)!.revisionId = id;
  return id;
}

function addProposal(
  w: W,
  projectId: string,
  pieceId: string,
  options: { resultingRevisionId?: string; status?: 'applied' | 'open'; targetPieceId?: string | null; appliedId?: string | null } = {},
): string {
  const id = randomUUID();
  const revision = w.pieceRevisions.find((item) => item.id === w.pieces.find((p) => p.id === pieceId)?.revisionId)!;
  w.proposals.push({
    id,
    requestId: addRequest(w, projectId, 'completed').id,
    target: { projectId, pieceId: null, revisionId: null },
    context: revision.context,
    change: { kind: 'createPiece', name: 'Test', body: revision.body },
    appliedChange: { kind: 'createPiece', name: 'Test', body: revision.body },
    explanation: 'Applied edit',
    appliedId: options.appliedId === undefined ? pieceId : options.appliedId,
    status: options.status ?? 'applied',
    createdAt: at,
    ...(options.resultingRevisionId === undefined ? {} : { resultingRevisionId: options.resultingRevisionId }),
  });
  return id;
}

function preference(projectId: string, overrides: Partial<Preference> = {}): Preference {
  return {
    id: randomUUID(), projectId, version: 1, category: 'opening', scope: 'linkedin',
    instruction: 'Open with the observation.', active: true, origin: 'manual',
    createdAt: at, updatedAt: at, ...overrides,
  };
}

function seed(w: W, ...items: Preference[]): W {
  for (const item of items) {
    w.writingSettings ??= [];
    if (!w.writingSettings.some(setting => setting.projectId === item.projectId)) w.writingSettings.push({ projectId: item.projectId, version: 1, enabled: false });
  }
  w.writingPreferences = [...(w.writingPreferences ?? []), ...items];
  return w;
}

function addRequest(
  w: W,
  projectId: string,
  status: Req['status'],
  refs?: WritingRef[],
  channel: Req['channel'] = 'linkedin',
): Req {
  const request: Req = {
    id: randomUUID(), retryOf: null,
    target: { projectId, pieceId: null, revisionId: null },
    context: { briefRevisionId: w.projects.find((p) => p.id === projectId)!.briefRevisionId, sourceRevisionIds: [] },
    sourceRevisionIds: [], includeBrief: true, includeBrand: true,
    purpose: 'draft', prompt: 'Draft a launch post', channel, selection: null,
    status, error: '', createdAt: at,
    ...(refs ? { writingRefs: refs } : {}),
  };
  w.requests.push(request);
  return request;
}

function preview(w: W, projectId: string, channel: 'linkedin' | 'x', excluded: string[] = []) {
  return previewWritingMemory(w, { expectedAccountEpoch: 0, projectId, purpose: 'draft', channel, excluded });
}

function enable(w: W, projectId: string): void {
  const setting = (w.writingSettings ?? []).find((item) => item.projectId === projectId);
  if (setting) {
    setting.enabled = true;
    setting.version += 1;
    return;
  }
  w.writingSettings = [...(w.writingSettings ?? []), { projectId, enabled: true, version: 1 }];
}

function refs(...items: Preference[]): WritingRef[] {
  return items.map((item) => ({ id: item.id, version: item.version }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(at));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('validWritingMemory', () => {
  it('accepts a legacy workspace without E16 collections', () => {
    const { w } = fixture();
    expect(workspaceSchema.safeParse(w).success).toBe(true);
    expect(validWritingMemory(w)).toBe(true);
  });

  it('rejects records outside the workspace projects', () => {
    const { w, projectId } = fixture();
    seed(w, preference(randomUUID()));
    expect(validWritingMemory(w)).toBe(false);
    w.writingPreferences = [];
    w.writingSettings = [{ projectId: randomUUID(), enabled: true, version: 1 }];
    expect(validWritingMemory(w)).toBe(false);
    w.writingSettings = [];
    expect(validWritingMemory(w)).toBe(true);
    expect(projectId).toBeTruthy();
  });

  it('rejects two active preferences in one category and scope', () => {
    const { w, projectId } = fixture();
    seed(w, preference(projectId), preference(projectId, { id: randomUUID(), instruction: 'Start with a number.' }));
    expect(validWritingMemory(w)).toBe(false);
  });

  it('allows a paused record in an occupied slot', () => {
    const { w, projectId } = fixture();
    seed(w, preference(projectId), preference(projectId, { instruction: 'Start with a number.', active: false }));
    expect(validWritingMemory(w)).toBe(true);
  });

  it('rejects identical normalized instructions in overlapping scopes', () => {
    const { w, projectId } = fixture();
    seed(w, preference(projectId, { instruction: 'Open with the observation.' }),
      preference(projectId, { scope: 'both', instruction: 'OPEN with the observation.' }));
    expect(validWritingMemory(w)).toBe(false);
  });

  it('allows the same instruction in separate channels', () => {
    const { w, projectId } = fixture();
    seed(w, preference(projectId, { instruction: 'Open with the observation.' }),
      preference(projectId, { scope: 'x', instruction: 'Open with the observation.' }));
    expect(validWritingMemory(w)).toBe(true);
  });

  it('rejects an example whose proposal produced another revision', () => {
    const { w, projectId, pieceId, revisionId } = fixture();
    const matched = addProposal(w, projectId, pieceId, { resultingRevisionId: revisionId });
    const stray = addProposal(w, projectId, pieceId, { resultingRevisionId: randomUUID() });
    expect(validExample(w, projectId, { pieceId, revisionId, proposalId: matched })).toBe(true);
    expect(validExample(w, projectId, { pieceId, revisionId, proposalId: stray })).toBe(false);
    seed(w, preference(projectId, { example: { pieceId, revisionId, proposalId: stray } }));
    expect(validWritingMemory(w)).toBe(false);
    w.writingPreferences = [];
    w.proposals = w.proposals.filter(p => p.id !== stray);
    seed(w, preference(projectId, { origin: 'edit', example: { pieceId, revisionId, proposalId: matched } }));
    expect(validWritingMemory(w)).toBe(true);
  });

  it('rejects an example whose proposal was never applied', () => {
    const { w, projectId, pieceId, revisionId } = fixture();
    const open = addProposal(w, projectId, pieceId, { resultingRevisionId: revisionId, status: 'open' });
    expect(validExample(w, projectId, { pieceId, revisionId, proposalId: open })).toBe(false);
  });

  it('keeps before-then-after example order', () => {
    const { w, projectId, pieceId, revisionId } = fixture();
    const before = revisionId;
    const after = addRevision(w, pieceId, 'Our trial lasted six weeks, not eight.');
    expect(validExample(w, projectId, { pieceId, revisionId: after, beforeRevisionId: before })).toBe(true);
    expect(validExample(w, projectId, { pieceId, revisionId: before, beforeRevisionId: after })).toBe(false);
    seed(w, preference(projectId, { example: { pieceId, revisionId: before, beforeRevisionId: after } }));
    expect(validWritingMemory(w)).toBe(false);
  });

  it('bounds an example range by the saved segment', () => {
    const { w, projectId, pieceId, revisionId } = fixture();
    expect(validExample(w, projectId, { pieceId, revisionId, range: { segment: 0, start: 0, end: 3 } })).toBe(true);
    expect(validExample(w, projectId, { pieceId, revisionId, range: { segment: 0, start: 3, end: 3 } })).toBe(false);
    expect(validExample(w, projectId, { pieceId, revisionId, range: { segment: 1, start: 0, end: 3 } })).toBe(false);
    const text = w.pieceRevisions.find((item) => item.id === revisionId)!.body.segments[0]!;
    expect(validExample(w, projectId, { pieceId, revisionId, range: { segment: 0, start: 0, end: text.length + 1 } })).toBe(false);
  });

  it('rejects examples from another project', () => {
    const { w, projectId, pieceId, revisionId } = fixture();
    expect(validExample(w, addProject(w, 'Other'), { pieceId, revisionId, range: {segment:0,start:0,end:2} })).toBe(false);
    expect(validExample(w, projectId, { pieceId, revisionId, range: {segment:0,start:0,end:2} })).toBe(true);
  });

  it('enforces record limits and request reference shape', () => {
    const { w, projectId } = fixture();
    for (let index = 0; index <= maxPerProject; index++) {
      seed(w, preference(projectId, { id: randomUUID(), instruction: `Rule ${index}`, active: false }));
    }
    expect(validWritingMemory(w)).toBe(false);
    w.writingPreferences = Array.from({ length: maxPreferences + 1 }, (_, index) =>
      preference(randomUUID(), { id: randomUUID(), instruction: `Rule ${index}`, active: false }));
    w.projects = Array.from({ length: 11 }, () => {
      const id = randomUUID();
      return { id, name: 'P', archived: false, sourceIds: [], briefRevisionId: randomUUID(), createdAt: at, updatedAt: at };
    });
    w.writingPreferences = w.writingPreferences.map((item, index) => ({ ...item, projectId: w.projects[index % 11]!.id }));
    expect(validWritingMemory(w)).toBe(false);
    const small = fixture();
    seed(small.w, preference(small.projectId));
    addRequest(small.w, small.projectId, 'pending', [{ id: randomUUID(), version: 1 }]);
    expect(validWritingMemory(small.w)).toBe(true);
    small.w.requests[0]!.writingRefs = [{ id: 'a', version: 1 }, { id: 'a', version: 1 }];
    expect(validWritingMemory(small.w)).toBe(false);
  });
});

describe('previewWritingMemory', () => {
  it('sends nothing while the project setting is off', () => {
    const { w, projectId } = fixture();
    seed(w, preference(projectId));
    expect(preview(w, projectId, 'linkedin')).toEqual({
      settingsVersion: 1, enabled: false, effective: [], overridden: [], selected: [],
    });
  });

  it('orders the effective set by category and excludes only the selection', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    const words = preference(projectId, { category: 'words', instruction: 'Avoid game changer.' });
    const opening = preference(projectId, { category: 'opening', instruction: 'Lead with the result.' });
    const ending = preference(projectId, { category: 'ending', instruction: 'Close with one question.' });
    seed(w, words, opening, ending);
    const value = preview(w, projectId, 'linkedin');
    expect(value.settingsVersion).toBe(1);
    expect(value.enabled).toBe(true);
    expect(value.effective.map((item) => item.instruction))
      .toEqual([opening.instruction, ending.instruction, words.instruction]);
    expect(value.overridden).toEqual([]);
    expect(value.selected).toEqual(refs(opening, ending, words));
    const excluded = preview(w, projectId, 'linkedin', [ending.id]);
    expect(excluded.effective).toHaveLength(3);
    expect(excluded.selected).toEqual(refs(opening, words));
  });

  it('prefers the channel instruction and reports the broader one as overridden', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    const general = preference(projectId, { scope: 'both', instruction: 'Lead with the result.' });
    const linkedin = preference(projectId, { instruction: 'Lead with the result and the audience.' });
    seed(w, general, linkedin);
    expect(preview(w, projectId, 'linkedin').effective).toEqual([expect.objectContaining({ id: linkedin.id })]);
    expect(preview(w, projectId, 'linkedin').overridden).toEqual([expect.objectContaining({ id: general.id })]);
    expect(preview(w, projectId, 'linkedin').selected).toEqual([{ id: linkedin.id, version: 1 }]);
    expect(preview(w, projectId, 'x').effective).toEqual([expect.objectContaining({ id: general.id })]);
    expect(preview(w, projectId, 'x').overridden).toEqual([]);
  });

  it('never sends a paused preference and never copies live records', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    const paused = preference(projectId, { active: false });
    seed(w, paused);
    expect(preview(w, projectId, 'linkedin').effective).toEqual([]);
    const live = preference(projectId, { category: 'ending' });
    seed(w, live);
    const value = preview(w, projectId, 'linkedin');
    value.effective[0]!.instruction = 'Mutated copy';
    expect(w.writingPreferences?.find((item) => item.id === live.id)?.instruction).toBe(live.instruction);
  });

  it('rejects duplicate exclusions and an unavailable project', () => {
    const { w, projectId } = fixture();
    expect(() => preview(w, projectId, 'linkedin', [randomUUID(), randomUUID()])).not.toThrow();
    const repeated = randomUUID();
    expect(() => preview(w, projectId, 'linkedin', [repeated, repeated])).toThrow('INVALID_INPUT');
    expect(() => preview(w, randomUUID(), 'linkedin')).toThrow('NOT_FOUND');
    w.projects[0]!.archived = true;
    expect(() => preview(w, projectId, 'linkedin')).toThrow('NOT_FOUND');
  });
});

describe('admitWriting', () => {
  const start = (overrides: Record<string, unknown> = {}) => ({
    expectedAccountEpoch: 0, expectedRevision: 1, projectId: '', pieceId: null, sourceIds: [], includeBrief: true,
    includeBrand: true, purpose: 'draft' as const, prompt: 'Draft a post', channel: 'linkedin' as const,
    selection: null, ...overrides,
  });

  it('treats an omitted selection as no memory', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    seed(w, preference(projectId));
    expect(admitWriting(w, start({ projectId }))).toEqual([]);
  });

  it('persists the reviewed subset in send order', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    const opening = preference(projectId);
    const words = preference(projectId, { category: 'words', instruction: 'Avoid game changer.' });
    seed(w, opening, words);
    const selection = {
      purpose: 'draft' as const, channel: 'linkedin' as const, projectId, settingsVersion: 1, refs: refs(words),
    };
    expect(admitWriting(w, start({ projectId, writingSelection: selection }))).toEqual(refs(words));
    const both = { ...selection, refs: refs(opening, words) };
    expect(admitWriting(w, start({ projectId, writingSelection: both }))).toEqual(refs(opening, words));
    const empty = { ...selection, refs: [] };
    expect(admitWriting(w, start({ projectId, writingSelection: empty }))).toEqual([]);
  });

  it('never sends memory to a general chat or angle request', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    const saved = preference(projectId);
    seed(w, saved);
    const selection = { purpose: 'draft' as const, channel: 'linkedin' as const, projectId, settingsVersion: 1, refs: refs(saved) };
    expect(() => admitWriting(w, start({ projectId, purpose: 'chat', writingSelection: selection })))
      .toThrow('INVALID_INPUT');
    expect(() => admitWriting(w, start({ projectId, purpose: 'angles', writingSelection: selection })))
      .toThrow('INVALID_INPUT');
    expect(admitWriting(w, start({ projectId, purpose: 'chat' }))).toEqual([]);
  });

  it('rejects a mismatched task, channel or project', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    const saved = preference(projectId);
    seed(w, saved);
    const selection = { purpose: 'draft' as const, channel: 'linkedin' as const, projectId, settingsVersion: 1, refs: refs(saved) };
    expect(() => admitWriting(w, start({ projectId, purpose: 'revise', writingSelection: selection })))
      .toThrow('INVALID_INPUT');
    expect(() => admitWriting(w, start({ projectId, channel: 'x', writingSelection: selection })))
      .toThrow('INVALID_INPUT');
    expect(() => admitWriting(w, start({ projectId, writingSelection: { ...selection, projectId: randomUUID() } })))
      .toThrow('INVALID_INPUT');
  });

  it('rejects a stale settings version, stale reference or extra reference', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    const saved = preference(projectId);
    seed(w, saved);
    const selection = { purpose: 'draft' as const, channel: 'linkedin' as const, projectId, settingsVersion: 1, refs: refs(saved) };
    expect(() => admitWriting(w, start({ projectId, writingSelection: { ...selection, settingsVersion: 0 } })))
      .toThrow('CONFLICT');
    expect(() => admitWriting(w, start({ projectId, writingSelection: { ...selection, refs: [{ id: saved.id, version: 2 }] } })))
      .toThrow('CONFLICT');
    expect(() => admitWriting(w, start({ projectId, writingSelection: { ...selection, refs: [{ id: randomUUID(), version: 1 }] } })))
      .toThrow('INVALID_INPUT');
    expect(() => admitWriting(w, start({ projectId, writingSelection: { ...selection, refs: [refs(saved)[0]!, refs(saved)[0]!] } })))
      .toThrow('INVALID_INPUT');
  });

  it('rejects a wrong scope or reversed order and refuses a disabled project', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    const opening = preference(projectId);
    const words = preference(projectId, { category: 'words', instruction: 'Avoid game changer.' });
    const other = preference(projectId, { category: 'ending', scope: 'x', instruction: 'Close with a question.' });
    seed(w, opening, words, other);
    const settingsVersion = w.writingSettings!.find((item) => item.projectId === projectId)!.version;
    const base = { purpose: 'draft' as const, channel: 'linkedin' as const, projectId, settingsVersion };
    expect(() => admitWriting(w, start({ projectId, writingSelection: { ...base, refs: refs(other) } })))
      .toThrow('INVALID_INPUT');
    expect(() => admitWriting(w, start({ projectId, writingSelection: { ...base, refs: refs(words, opening) } })))
      .toThrow('INVALID_INPUT');
    const setting = w.writingSettings!.find((item) => item.projectId === projectId)!;
    setting.enabled = false;
    setting.version += 1;
    expect(() => admitWriting(w, start({
      projectId, writingSelection: { purpose: 'draft', channel: 'linkedin', projectId, settingsVersion: setting.version, refs: refs(opening) },
    }))).toThrow('CONFLICT');
  });
});

describe('writingCurrent and writingInstructions', () => {
  it('treats a request without references as current and returns no instructions', () => {
    const { w, projectId } = fixture();
    const request = addRequest(w, projectId, 'completed');
    expect(writingCurrent(w, request)).toBe(true);
    expect(writingInstructions(w, request)).toEqual([]);
  });

  it('returns the exact enabled instructions in request order', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    const opening = preference(projectId, { instruction: 'Lead with the result.' });
    const words = preference(projectId, { category: 'words', instruction: 'Avoid game changer.' });
    seed(w, opening, words);
    const request = addRequest(w, projectId, 'completed', refs(opening, words));
    expect(writingCurrent(w, request)).toBe(true);
    expect(writingInstructions(w, request)).toEqual(['Lead with the result.', 'Avoid game changer.']);
  });

  it('fails for a revoked, disabled, paused, edited, forgotten or overridden selection', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    const opening = preference(projectId);
    seed(w, opening);
    const request = addRequest(w, projectId, 'completed', refs(opening));
    expect(writingCurrent(w, request)).toBe(true);

    const revoked = addRequest(w, projectId, 'completed', refs(opening));
    revoked.writingRevoked = true;
    expect(writingCurrent(w, revoked)).toBe(false);
    expect(() => writingInstructions(w, revoked)).toThrow('CONFLICT');

    const paused = preference(projectId, { active: false });
    seed(w, paused);
    const pausedRequest = addRequest(w, projectId, 'completed', refs(paused));
    expect(writingCurrent(w, pausedRequest)).toBe(false);

    const edited = preference(projectId, { category: 'language', version: 2 });
    seed(w, edited);
    expect(writingCurrent(w, addRequest(w, projectId, 'completed', [{ id: edited.id, version: 1 }]))).toBe(false);
    expect(writingCurrent(w, addRequest(w, projectId, 'completed', refs(edited)))).toBe(true);

    const forgotten = preference(projectId, { category: 'ending' });
    seed(w, forgotten);
    const forgottenRequest = addRequest(w, projectId, 'completed', refs(forgotten));
    w.writingPreferences = w.writingPreferences!.filter((item) => item.id !== forgotten.id);
    expect(writingCurrent(w, forgottenRequest)).toBe(false);

    const general = preference(projectId, { category: 'structure', scope: 'both' });
    seed(w, general);
    const generalRequest = addRequest(w, projectId, 'completed', refs(general));
    expect(writingCurrent(w, generalRequest)).toBe(true);
    seed(w, preference(projectId, { category: 'structure', instruction: 'One point per segment.' }));
    expect(writingCurrent(w, generalRequest)).toBe(false);

    const setting = w.writingSettings!.find((item) => item.projectId === projectId)!;
    setting.enabled = false;
    expect(writingCurrent(w, request)).toBe(false);
  });

  it('fails for an archived project and for reordered references', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    const opening = preference(projectId);
    const words = preference(projectId, { category: 'words', instruction: 'Avoid game changer.' });
    seed(w, opening, words);
    const reversed = addRequest(w, projectId, 'completed', refs(words, opening));
    expect(writingCurrent(w, reversed)).toBe(false);
    w.projects[0]!.archived = true;
    expect(writingCurrent(w, addRequest(w, projectId, 'completed', refs(opening, words)))).toBe(false);
  });
});

describe('saveWritingPreference', () => {
  const input = (projectId: string, overrides: Record<string, unknown> = {}) => ({
    expectedAccountEpoch: 0, expectedRevision: 1, projectId, category: 'opening' as const,
    scope: 'linkedin' as const, instruction: 'Lead with the result.', existing: null, ...overrides,
  });

  it('creates a preference and keeps the project setting off', () => {
    const { w, projectId } = fixture();
    const id = saveWritingPreference(w, input(projectId));
    expect(id).toBeTruthy();
    expect(w.writingPreferences).toEqual([{
      id, projectId, version: 1, category: 'opening', scope: 'linkedin',
      instruction: 'Lead with the result.', active: true, origin: 'manual', createdAt: at, updatedAt: at,
    }]);
    expect(w.writingSettings).toEqual([{ projectId, enabled: false, version: 1 }]);
  });

  it('keeps an existing preference manageable after its example disappears without admitting broken new links', () => {
    const { w, projectId, pieceId, revisionId } = fixture();
    const example = { pieceId, revisionId, range: { segment: 0, start: 0, end: 3 } };
    const id = saveWritingPreference(w, input(projectId, { example }))!;
    w.pieces = [];
    w.pieceRevisions = [];
    expect(validWritingMemory(w)).toBe(true);
    expect(() => saveWritingPreference(w, input(projectId, { existing: { id, version: 1 }, example }))).toThrow('INVALID_INPUT');
    saveWritingPreference(w, input(projectId, { existing: { id, version: 1 }, instruction: 'Keep it short.' }));
    expect(validWritingMemory(w)).toBe(true);
    forgetWritingPreference(w, { expectedRevision: 1, expectedAccountEpoch: 0, projectId, preference: { id, version: 2 } });
    expect(w.writingPreferences).toEqual([]);
  });

  it('edits one instruction, advances both versions and replaces the example', () => {
    const { w, projectId, pieceId, revisionId } = fixture();
    const id = saveWritingPreference(w, input(projectId))!;
    const before = revisionId;
    const after = addRevision(w, pieceId, 'Our trial lasted six weeks, not eight.');
    vi.setSystemTime(new Date(later));
    const edited = saveWritingPreference(w, input(projectId, {
      instruction: 'Open with the observation.', existing: { id, version: 1 },
      example: { pieceId, revisionId: after, beforeRevisionId: before },
    }));
    expect(edited).toBe(id);
    const saved = w.writingPreferences![0]!;
    expect(saved).toMatchObject({
      instruction: 'Open with the observation.', version: 2, updatedAt: later, origin: 'edit',
      example: { pieceId, revisionId: after, beforeRevisionId: before },
    });
    expect(w.writingSettings).toEqual([{ projectId, enabled: false, version: 2 }]);
    vi.setSystemTime(new Date(later));
    saveWritingPreference(w, input(projectId, { instruction: 'Open with a fact.', existing: { id, version: 2 } }));
    expect(w.writingPreferences![0]!.example).toEqual({pieceId, revisionId: after, beforeRevisionId: before});
    expect(w.writingPreferences![0]!.origin).toBe('edit');
  });

  it('treats a null existing reference as a new record', () => {
    const { w, projectId } = fixture();
    const first = saveWritingPreference(w, input(projectId));
    const second = saveWritingPreference(w, input(projectId, {
      category: 'words', instruction: 'Avoid game changer.',
    }));
    expect(second).not.toBe(first);
    expect(w.writingPreferences).toHaveLength(2);
  });

  it('rejects an unknown or stale existing reference', () => {
    const { w, projectId } = fixture();
    const id = saveWritingPreference(w, input(projectId))!;
    expect(() => saveWritingPreference(w, input(projectId, { existing: { id: randomUUID(), version: 1 } })))
      .toThrow('NOT_FOUND');
    expect(() => saveWritingPreference(w, input(projectId, { existing: { id, version: 9 } })))
      .toThrow('CONFLICT');
    const other = addProject(w, 'Other');
    expect(() => saveWritingPreference(w, input(other, { existing: { id, version: 1 } })))
      .toThrow('NOT_FOUND');
  });

  it('requires the exact replacement for an occupied slot', () => {
    const { w, projectId } = fixture();
    const occupied = saveWritingPreference(w, input(projectId))!;
    const snapshot = JSON.stringify(w);
    expect(() => saveWritingPreference(w, input(projectId, {
      scope: 'linkedin', instruction: 'Start with the outcome.',
    }))).toThrow('CONFLICT');
    expect(JSON.stringify(w)).toBe(snapshot);
    expect(() => saveWritingPreference(w, input(projectId, {
      scope: 'linkedin', instruction: 'Start with the outcome.', replace: { id: occupied, version: 2 },
    }))).toThrow('CONFLICT');
    expect(() => saveWritingPreference(w, input(projectId, {
      scope: 'x', instruction: 'Start with the outcome.', replace: { id: occupied, version: 1 },
    }))).toThrow('CONFLICT');
    vi.setSystemTime(new Date(later));
    const replacement = saveWritingPreference(w, input(projectId, {
      scope: 'linkedin', instruction: 'Start with the outcome.', replace: { id: occupied, version: 1 },
    }))!;
    expect(replacement).not.toBe(occupied);
    expect(w.writingPreferences).toHaveLength(1);
    expect(w.writingPreferences![0]).toMatchObject({ id: replacement, scope: 'linkedin', instruction: 'Start with the outcome.' });
    expect(w.writingSettings![0]!.version).toBe(2);
  });

  it('rejects an identical instruction in an overlapping scope only', () => {
    const { w, projectId } = fixture();
    saveWritingPreference(w, input(projectId));
    expect(() => saveWritingPreference(w, input(projectId, { category: 'ending' })))
      .toThrow('CONFLICT');
    expect(saveWritingPreference(w, input(projectId, { scope: 'x' }))).toBeTruthy();
    expect(() => saveWritingPreference(w, input(projectId, {
      category: 'ending', instruction: 'lead with the RESULT.',
    }))).toThrow('CONFLICT');
  });

  it('rejects invalid instructions and an unverified example', () => {
    const { w, projectId, pieceId, revisionId } = fixture();
    expect(() => saveWritingPreference(w, input(projectId, { instruction: ' ' }))).toThrow('INVALID_INPUT');
    expect(() => saveWritingPreference(w, input(projectId, { instruction: 'Lead with the result. ' }))).toThrow('INVALID_INPUT');
    expect(() => saveWritingPreference(w, input(projectId, { instruction: 'x'.repeat(241) }))).toThrow('INVALID_INPUT');
    expect(() => saveWritingPreference(w, input(projectId, {
      example: { pieceId, revisionId, proposalId: randomUUID() },
    }))).toThrow('INVALID_INPUT');
    expect(() => saveWritingPreference(w, input(projectId, {
      example: { pieceId: randomUUID(), revisionId },
    }))).toThrow('INVALID_INPUT');
    const proposal = addProposal(w, projectId, pieceId, { resultingRevisionId: revisionId });
    const id = saveWritingPreference(w, input(projectId, {
      example: { pieceId, revisionId, proposalId: proposal },
    }))!;
    expect(w.writingPreferences![0]).toMatchObject({ id, origin: 'edit' });
    expect(w.writingPreferences![0]!.example).toEqual({ pieceId, revisionId, proposalId: proposal });
  });

  it('derives a passage origin from a range example', () => {
    const { w, projectId, pieceId, revisionId } = fixture();
    saveWritingPreference(w, input(projectId, {
      example: { pieceId, revisionId, range: { segment: 0, start: 0, end: 5 } },
    }));
    expect(w.writingPreferences![0]!.origin).toBe('passage');
  });

  it('enforces the per-project and workspace record limits', () => {
    const { w, projectId } = fixture();
    w.writingPreferences = Array.from({ length: maxPerProject }, (_, index) =>
      preference(projectId, { id: randomUUID(), instruction: `Rule ${index}`, active: false }));
    enable(w, projectId);
    expect(validWritingMemory(w)).toBe(true);
    expect(() => saveWritingPreference(w, input(projectId))).toThrow('LIMIT_EXCEEDED');
    w.projects = Array.from({ length: 11 }, () => {
      const id = randomUUID();
      return { id, name: 'P', archived: false, sourceIds: [], briefRevisionId: randomUUID(), createdAt: at, updatedAt: at };
    });
    w.writingPreferences = Array.from({ length: maxPreferences }, (_, index) =>
      preference(w.projects[index % 11]!.id, { id: randomUUID(), instruction: `Rule ${index}`, active: false }));
    w.writingSettings = w.projects.map(p => ({projectId:p.id, version:1, enabled:false}));
    expect(validWritingMemory(w)).toBe(true);
    expect(() => saveWritingPreference(w, input(w.projects[0]!.id))).toThrow('LIMIT_EXCEEDED');
    expect(w.writingPreferences).toHaveLength(maxPreferences);
  });
});

describe('setWritingPreferenceState', () => {
  it('pauses and resumes one version', () => {
    const { w, projectId } = fixture();
    const id = saveWritingPreference(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, category: 'opening',
      scope: 'linkedin', instruction: 'Lead with the result.', existing: null,
    })!;
    vi.setSystemTime(new Date(later));
    expect(setWritingPreferenceState(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, active: false,
      preference: { id, version: 1 },
    })).toBe(id);
    expect(w.writingPreferences![0]).toMatchObject({ active: false, version: 2, updatedAt: later });
    expect(w.writingSettings![0]!.version).toBe(2);
    expect(setWritingPreferenceState(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, active: false,
      preference: { id, version: 2 },
    })).toBeNull();
    expect(w.writingPreferences![0]!.version).toBe(2);
    expect(setWritingPreferenceState(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, active: true,
      preference: { id, version: 2 },
    })).toBe(id);
    expect(w.writingPreferences![0]).toMatchObject({ active: true, version: 3 });
    expect(w.writingSettings![0]!.version).toBe(3);
  });

  it('rejects a resume into an occupied slot without the exact replacement', () => {
    const { w, projectId } = fixture();
    const paused = preference(projectId, { instruction: 'Start with the outcome.', active: false });
    const occupied = preference(projectId);
    seed(w, paused, occupied);
    enable(w, projectId);
    const base = { expectedAccountEpoch: 0, expectedRevision: 1, projectId, active: true };
    expect(() => setWritingPreferenceState(w, {
      ...base, preference: { id: paused.id, version: 1 },
    })).toThrow('CONFLICT');
    expect(() => setWritingPreferenceState(w, {
      ...base, preference: { id: paused.id, version: 1 }, replace: { id: occupied.id, version: 4 },
    })).toThrow('CONFLICT');
    expect(setWritingPreferenceState(w, {
      ...base, preference: { id: paused.id, version: 1 }, replace: { id: occupied.id, version: 1 },
    })).toBe(paused.id);
    expect(w.writingPreferences).toHaveLength(1);
    expect(w.writingPreferences![0]).toMatchObject({ id: paused.id, active: true, version: 2 });
  });

  it('rejects a replacement while pausing and unknown or stale references', () => {
    const { w, projectId } = fixture();
    const id = saveWritingPreference(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, category: 'opening',
      scope: 'linkedin', instruction: 'Lead with the result.', existing: null,
    })!;
    expect(() => setWritingPreferenceState(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, active: false,
      preference: { id, version: 1 }, replace: { id, version: 1 },
    })).toThrow('INVALID_INPUT');
    expect(() => setWritingPreferenceState(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, active: false,
      preference: { id: randomUUID(), version: 1 },
    })).toThrow('NOT_FOUND');
    expect(() => setWritingPreferenceState(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, active: false,
      preference: { id, version: 5 },
    })).toThrow('CONFLICT');
  });
});

describe('setWritingMemoryEnabled', () => {
  it('creates a setting only for an explicit enable', () => {
    const { w, projectId } = fixture();
    expect(setWritingMemoryEnabled(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, enabled: false, settingsVersion: 0,
    })).toBeNull();
    expect(w.writingSettings).toBeUndefined();
    expect(() => setWritingMemoryEnabled(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, enabled: true, settingsVersion: 3,
    })).toThrow('CONFLICT');
    expect(setWritingMemoryEnabled(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, enabled: true, settingsVersion: 0,
    })).toBeNull();
    expect(w.writingSettings).toEqual([{ projectId, enabled: true, version: 1 }]);
  });

  it('compares every change against the reviewed settings version', () => {
    const { w, projectId } = fixture();
    enable(w, projectId);
    expect(() => setWritingMemoryEnabled(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, enabled: false, settingsVersion: 0,
    })).toThrow('CONFLICT');
    expect(setWritingMemoryEnabled(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, enabled: true, settingsVersion: 1,
    })).toBeNull();
    expect(w.writingSettings![0]!.version).toBe(1);
    vi.setSystemTime(new Date(later));
    expect(setWritingMemoryEnabled(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, enabled: false, settingsVersion: 1,
    })).toBeNull();
    expect(w.writingSettings).toEqual([{ projectId, enabled: false, version: 2 }]);
  });

  it('revokes every affected request in this project only', () => {
    const { w, projectId } = fixture();
    const other = addProject(w, 'Other');
    enable(w, projectId);
    enable(w, other);
    const saved = preference(projectId);
    const foreign = preference(other);
    seed(w, saved, foreign);
    const pending = addRequest(w, projectId, 'pending', refs(saved));
    const running = addRequest(w, projectId, 'running', refs(saved));
    const completed = addRequest(w, projectId, 'completed', refs(saved));
    const stopped = addRequest(w, projectId, 'stopped', refs(saved));
    const untouched = addRequest(w, projectId, 'pending');
    const foreignRequest = addRequest(w, other, 'pending', refs(foreign));
    setWritingMemoryEnabled(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, enabled: false, settingsVersion: 1,
    });
    for (const request of [pending, running]) {
      expect(request.status).toBe('failed');
      expect(request.error).toBe(revokedMessage);
      expect(request.writingRevoked).toBe(true);
    }
    for (const request of [completed, stopped]) {
      expect(request.status).toBe(request === completed ? 'completed' : 'stopped');
      expect(request.writingRevoked).toBe(true);
    }
    expect(untouched.writingRevoked).toBeUndefined();
    expect(untouched.status).toBe('pending');
    expect(foreignRequest.writingRevoked).toBeUndefined();
    expect(foreignRequest.status).toBe('pending');
  });

  it('does not revoke anything when memory is enabled', () => {
    const { w, projectId } = fixture();
    const saved = preference(projectId);
    seed(w, saved);
    const request = addRequest(w, projectId, 'running', refs(saved));
    setWritingMemoryEnabled(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, enabled: true, settingsVersion: 1,
    });
    expect(request.status).toBe('running');
    expect(request.writingRevoked).toBeUndefined();
  });
});

describe('forgetWritingPreference', () => {
  it('removes one record, advances the setting and revokes only its requests', () => {
    const { w, projectId } = fixture();
    const first = preference(projectId);
    const second = preference(projectId, { category: 'words', instruction: 'Avoid game changer.' });
    seed(w, first, second);
    enable(w, projectId);
    const affected = addRequest(w, projectId, 'running', [{ id: first.id, version: 1 }, { id: second.id, version: 1 }]);
    const independent = addRequest(w, projectId, 'running', refs(second));
    expect(forgetWritingPreference(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, preference: { id: first.id, version: 1 },
    })).toBe(first.id);
    expect(w.writingPreferences!.map((item) => item.id)).toEqual([second.id]);
    expect(w.writingSettings![0]!.version).toBe(3);
    expect(affected).toMatchObject({ status: 'failed', writingRevoked: true, error: revokedMessage });
    expect(independent.status).toBe('running');
    expect(independent.writingRevoked).toBeUndefined();
  });

  it('requires the current version and the owning project', () => {
    const { w, projectId } = fixture();
    const saved = preference(projectId);
    seed(w, saved);
    expect(() => forgetWritingPreference(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, preference: { id: saved.id, version: 2 },
    })).toThrow('CONFLICT');
    expect(() => forgetWritingPreference(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, preference: { id: randomUUID(), version: 1 },
    })).toThrow('NOT_FOUND');
    expect(w.writingPreferences).toHaveLength(1);
  });
});

describe('clearWritingMemory', () => {
  it('removes and disables one project after the reviewed count', () => {
    const { w, projectId } = fixture();
    const other = addProject(w, 'Other');
    const first = preference(projectId);
    const second = preference(projectId, { category: 'words', instruction: 'Avoid game changer.' });
    const foreign = preference(other);
    seed(w, first, second, foreign);
    enable(w, projectId);
    enable(w, other);
    const affected = addRequest(w, projectId, 'pending', refs(first));
    const unaffected = addRequest(w, other, 'pending', refs(foreign));
    expect(() => clearWritingMemory(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, settingsVersion: 2, count: 3,
    })).toThrow('CONFLICT');
    expect(() => clearWritingMemory(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, settingsVersion: 0, count: 2,
    })).toThrow('CONFLICT');
    expect(clearWritingMemory(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, settingsVersion: 2, count: 2,
    })).toBeNull();
    expect(w.writingPreferences!.map((item) => item.id)).toEqual([foreign.id]);
    expect(w.writingSettings!.find((item) => item.projectId === projectId)).toEqual({ projectId, enabled: false, version: 3 });
    expect(w.writingSettings!.find((item) => item.projectId === other)).toEqual({ projectId: other, enabled: true, version: 2 });
    expect(affected).toMatchObject({ status: 'failed', writingRevoked: true, error: revokedMessage });
    expect(unaffected.status).toBe('pending');
    expect(unaffected.writingRevoked).toBeUndefined();
  });

  it('leaves an empty project without a setting untouched', () => {
    const { w, projectId } = fixture();
    expect(clearWritingMemory(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, settingsVersion: 0, count: 0,
    })).toBeNull();
    expect(w.writingSettings).toBeUndefined();
    expect(w.writingPreferences).toBeUndefined();
  });

  it('keeps a version after clearing so older previews cannot match', () => {
    const { w, projectId } = fixture();
    const saved = preference(projectId);
    seed(w, saved);
    enable(w, projectId);
    clearWritingMemory(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, settingsVersion: 2, count: 1,
    });
    expect(w.writingSettings).toEqual([{ projectId, enabled: false, version: 3 }]);
    expect(w.writingPreferences).toEqual([]);
    expect(preview(w, projectId, 'linkedin')).toEqual({
      settingsVersion: 3, enabled: false, effective: [], overridden: [], selected: [],
    });
    expect(() => clearWritingMemory(w, {
      expectedAccountEpoch: 0, expectedRevision: 1, projectId, settingsVersion: 1, count: 0,
    })).toThrow('CONFLICT');
  });
});
