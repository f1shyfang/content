import { describe, expect, it, vi } from 'vitest';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import { ResourceWriteError } from '../../../src/electron-main/persistence/public';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
import type { Result } from '../../../src/shared/types/ipc';
vi.mock('../../../src/electron-main/startup/delivery', () => ({ deliverApprovedText: async () => true }));
import { createStore } from '../../../src/electron-main/features/content/store';
const allowed = { isAuthorized: () => true };
const value = <T>(result: Result<T>): T => { if (!result.ok) throw new Error(result.error.code); return result.value; };
const code = <T>(result: Result<T>) => result.ok ? 'OK' : result.error.code;
const details = (date: string) => ({ kind: 'date' as const, date, preparationDate: null });
function fixture() {
  let raw: string | null = null;
  const handle: ResourceHandle<'content.workspace'> = { [resourceHandleBrand]: { resource: 'content.workspace', invariant: v => v }, read: async () => raw, replace: async text => { raw = text; } };
  const services: ContentServices = {
    getAccount: () => ({ epoch: 0, configured: false, mode: 'device', email: '', aiAvailable: false }),
    signIn: async () => ({ ok: true, value: { status: 'signedIn' } }), signUp: async () => ({ ok: true, value: { status: 'checkEmail' } }), signOut: async () => ({ ok: true, value: { status: 'signedOut' } }), recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }), loadWorkspace: async () => ({ ok: true, value: null }), saveWorkspace: async () => ({ ok: true, value: null }), generate: async () => { throw new Error('unavailable'); }, dispose: () => {},
  };
  return { handle, services, getRaw: () => raw, setRaw: (value: string) => { raw = value; } };
}
describe('calendar owner', () => {
  it('preserves plan history and requires the latest token after removal and publication', async () => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Project' }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: 'Post', channel: 'linkedin' }, allowed)).id!;
    value(await store.savePlan({ expectedRevision: 2, pieceId, expectedPlanVersionId: null, details: details('2026-11-20') }, allowed));
    let w = value(await store.readWorkspace(null, allowed));
    const first = w.calendar!.plans[0]!, initial = first.versions[0]!;
    value(await store.removePlan({ expectedRevision: 3, pieceId, expectedPlanVersionId: initial.id }, allowed));
    w = value(await store.readWorkspace(null, allowed));
    expect(code(await store.savePlan({ expectedRevision: 4, pieceId, expectedPlanVersionId: null, details: details('2026-11-21') }, allowed))).toBe('CONFLICT');
    value(await store.savePlan({ expectedRevision: 4, pieceId, expectedPlanVersionId: w.calendar!.plans[0]!.versions[1]!.id, details: details('2026-11-21') }, allowed));
    w = value(await store.readWorkspace(null, allowed));
    const active = w.calendar!.plans[1]!, revisionId = w.pieces[0]!.revisionId;
    value(await store.recordPublication({ expectedRevision: 5, pieceId, revisionId, publishedAt: '2026-11-22', reference: '', notes: '', plan: { planId: active.id, expectedPlanVersionId: active.versions[0]!.id } }, allowed));
    w = value(await store.readWorkspace(null, allowed));
    expect(w.calendar!.plans[1]!.versions[1]!.outcome.kind).toBe('fulfilled');
    expect(w.calendar!.plans[1]!.versions[1]!.details.date).toBe('2026-11-21');
    expect(w.publications[0]!.publishedAt).toBe('2026-11-22');
    await store.dispose();
    const reloaded = await createStore({ ...f.handle }, () => {}, f.services);
    expect(value(await reloaded.readWorkspace(null, allowed)).calendar!.plans).toHaveLength(2);
    await reloaded.dispose();
  });
  it('validates clock changes and applies proposals atomically against the latest versions', async () => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Project' }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: 'Post', channel: 'x' }, allowed)).id!;
    const gap = { kind: 'timed' as const, date: '2026-03-08', time: '02:30', timeZone: 'America/New_York', instant: '2026-03-08T07:30:00.000Z', preparationDate: null };
    expect(code(await store.savePlan({ expectedRevision: 2, pieceId, expectedPlanVersionId: null, details: gap }, allowed))).toBe('INVALID_INPUT');
    value(await store.savePlan({ expectedRevision: 2, pieceId, expectedPlanVersionId: null, details: details('2026-11-20') }, allowed));
    let w = value(await store.readWorkspace(null, allowed));
    const initial = w.calendar!.plans[0]!.versions[0]!.id;
    const conversationId = value(await store.askCalendar({ expectedRevision: 3, scope: { projectIds: [projectId], from: '2026-11-01', to: '2026-11-30', timeZone: 'UTC' }, pieceIds: [pieceId], prompt: 'Move these to 2026-11-25' }, allowed)).id!;
    value(await store.savePlan({ expectedRevision: 4, pieceId, expectedPlanVersionId: initial, details: details('2026-11-21') }, allowed));
    expect(code(await store.applyCalendarProposal({ expectedRevision: 5, conversationId, edits: null }, allowed))).toBe('CONFLICT');
    w = value(await store.readWorkspace(null, allowed));
    expect(w.calendar!.conversations[0]!.status).toBe('open');
    expect(w.calendar!.plans[0]!.versions.at(-1)!.details.date).toBe('2026-11-21');
    await store.dispose();
  });
  it('saves a scoped proposal as one change and supports both valid fold instants', async () => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Project' }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: 'Post', channel: 'linkedin' }, allowed)).id!;
    const fold = { kind: 'timed' as const, date: '2026-11-01', time: '01:30', timeZone: 'America/New_York', instant: '2026-11-01T05:30:00.000Z', preparationDate: null };
    const initial = value(await store.savePlan({ expectedRevision: 2, pieceId, expectedPlanVersionId: null, details: fold }, allowed)).id!;
    const second = value(await store.savePlan({ expectedRevision: 3, pieceId, expectedPlanVersionId: initial, details: { ...fold, instant: '2026-11-01T06:30:00.000Z' } }, allowed)).id!;
    const conversationId = value(await store.askCalendar({ expectedRevision: 4, scope: { projectIds: [projectId], from: '2026-11-01', to: '2026-11-30', timeZone: 'UTC' }, pieceIds: [pieceId], prompt: 'Move to 2026-11-25' }, allowed)).id!;
    const before = value(await store.readWorkspace(null, allowed));
    expect(before.calendar!.conversations[0]!.changes[0]!.expectedPlanVersionId).toBe(second);
    value(await store.applyCalendarProposal({ expectedRevision: 5, conversationId, edits: null }, allowed));
    const after = value(await store.readWorkspace(null, allowed));
    expect(after.calendar!.conversations[0]!.status).toBe('applied');
    expect(after.calendar!.conversations[0]!.appliedChanges).toEqual([{ pieceId, next: { ...fold, date: '2026-11-25', instant: '2026-11-25T06:30:00.000Z' } }]);
    expect(after.calendar!.plans[0]!.versions.at(-1)!.details.date).toBe('2026-11-25');
    expect(after.pieces).toEqual(before.pieces);
    await store.dispose();
    const reloaded = await createStore({ ...f.handle }, () => {}, f.services);
    expect(value(await reloaded.readWorkspace(null, allowed)).calendar!.conversations[0]!.status).toBe('applied');
    await reloaded.dispose();
  });

  it('does not partially apply a stale multi-piece proposal', async () => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Project' }, allowed)).id!;
    const a = value(await store.createPiece({ expectedRevision: 1, projectId, name: 'A', channel: 'linkedin' }, allowed)).id!;
    const b = value(await store.createPiece({ expectedRevision: 2, projectId, name: 'B', channel: 'x' }, allowed)).id!;
    const aVersion = value(await store.savePlan({ expectedRevision: 3, pieceId: a, expectedPlanVersionId: null, details: details('2026-11-20') }, allowed)).id!;
    value(await store.savePlan({ expectedRevision: 4, pieceId: b, expectedPlanVersionId: null, details: details('2026-11-20') }, allowed));
    const conversationId = value(await store.askCalendar({ expectedRevision: 5, scope: { projectIds: [projectId], from: '2026-11-01', to: '2026-11-30', timeZone: 'UTC' }, pieceIds: [a, b], prompt: 'Move to 2026-11-25' }, allowed)).id!;
    const removed = value(await store.removePlan({ expectedRevision: 6, pieceId: a, expectedPlanVersionId: aVersion }, allowed)).id!;
    value(await store.savePlan({ expectedRevision: 7, pieceId: a, expectedPlanVersionId: removed, details: details('2026-11-20') }, allowed));
    expect(code(await store.applyCalendarProposal({ expectedRevision: 8, conversationId, edits: null }, allowed))).toBe('CONFLICT');
    const w = value(await store.readWorkspace(null, allowed));
    expect(w.calendar!.plans.find(plan => plan.pieceId === b)!.versions).toHaveLength(1);
    expect(w.calendar!.conversations[0]!.status).toBe('open');
    await store.dispose();
  });
  it('rejects ambiguous moves and confines answers to their scope', async () => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Project' }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: 'Timed', channel: 'linkedin' }, allowed)).id!;
    value(await store.savePlan({ expectedRevision: 2, pieceId, expectedPlanVersionId: null, details: { kind: 'timed', date: '2026-10-30', time: '01:30', timeZone: 'America/New_York', instant: '2026-10-30T05:30:00.000Z', preparationDate: null } }, allowed));
    value(await store.askCalendar({ expectedRevision: 3, scope: { projectIds: [projectId], from: '2026-10-01', to: '2026-10-31', timeZone: 'America/New_York' }, pieceIds: [pieceId], prompt: 'Move to 2026-11-01' }, allowed));
    const w = value(await store.readWorkspace(null, allowed));
    expect(w.calendar!.conversations[0]!.status).toBe('answer');
    expect(w.calendar!.conversations[0]!.answer).toMatch(/ambiguous/);
    await store.dispose();
  });

  it('keeps the old snapshot after an unsuccessful save and enforces account authorization', async () => {
    const f = fixture();
    let failWrites = false;
    const replace = f.handle.replace;
    f.handle.replace = async text => { if (failWrites) throw new ResourceWriteError(false); await replace(text); };
    const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Project' }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: 'Post', channel: 'x' }, allowed)).id!;
    failWrites = true;
    expect(code(await store.savePlan({ expectedRevision: 2, pieceId, expectedPlanVersionId: null, details: details('2026-11-20') }, allowed))).toBe('STORE_UNAVAILABLE');
    expect(value(await store.readWorkspace(null, allowed)).calendar).toBeUndefined();
    failWrites = false;
    expect(code(await store.savePlan({ expectedRevision: 2, pieceId, expectedPlanVersionId: null, details: details('2026-11-20') }, { isAuthorized: () => false }))).toBe('FORBIDDEN');
    value(await store.savePlan({ expectedRevision: 2, pieceId, expectedPlanVersionId: null, details: details('2026-11-20') }, allowed));
    f.services.getAccount = () => ({ epoch: 1, configured: false, mode: 'signedOut', email: '', aiAvailable: false });
    expect(code(await store.readWorkspace(null, allowed))).toBe('FORBIDDEN');
    await store.dispose();
  });
  it('does not disclose next-week pieces outside the stated range', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-16T12:00:00Z'));
    try {
      const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
      const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Project' }, allowed)).id!;
      const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: 'Secret outside range', channel: 'linkedin' }, allowed)).id!;
      value(await store.savePlan({ expectedRevision: 2, pieceId, expectedPlanVersionId: null, details: details('2026-11-24') }, allowed));
      value(await store.askCalendar({ expectedRevision: 3, scope: { projectIds: [projectId], from: '2026-11-16', to: '2026-11-20', timeZone: 'UTC' }, pieceIds: [], prompt: 'What is planned for next week?' }, allowed));
      const w = value(await store.readWorkspace(null, allowed));
      expect(w.calendar!.conversations[0]!.answer).not.toContain('Secret outside range');
      await store.dispose();
    } finally { vi.useRealTimers(); }
  });

  it('loads an old workspace and rejects corrupt plan history on restart', async () => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Existing' }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: 'Post', channel: 'linkedin' }, allowed)).id!;
    await store.dispose();
    const old = await createStore({ ...f.handle }, () => {}, f.services);
    expect(value(await old.readWorkspace(null, allowed)).calendar).toBeUndefined();
    const versionId = value(await old.savePlan({ expectedRevision: 2, pieceId, expectedPlanVersionId: null, details: details('2026-11-20') }, allowed)).id!;
    value(await old.removePlan({ expectedRevision: 3, pieceId, expectedPlanVersionId: versionId }, allowed));
    await old.dispose();
    const raw = JSON.parse(f.getRaw()!) as { calendar: { plans: { versions: { outcome: { kind: string } }[] }[] } };
    raw.calendar.plans[0]!.versions[0]!.outcome.kind = 'removed';
    f.setRaw(JSON.stringify(raw));
    const corrupt = await createStore({ ...f.handle }, () => {}, f.services);
    expect(code(await corrupt.readWorkspace(null, allowed))).toBe('STORE_UNAVAILABLE');
    await corrupt.dispose();
  });

  it('moves a timed plan on the requested date in the scope timezone', async () => {
    const f = fixture(), store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Project' }, allowed)).id!;
    const pieceId = value(await store.createPiece({ expectedRevision: 1, projectId, name: 'Late post', channel: 'linkedin' }, allowed)).id!;
    value(await store.savePlan({ expectedRevision: 2, pieceId, expectedPlanVersionId: null, details: { kind: 'timed', date: '2026-11-20', time: '23:00', timeZone: 'America/New_York', instant: '2026-11-21T04:00:00.000Z', preparationDate: '2026-11-19' } }, allowed));
    value(await store.askCalendar({ expectedRevision: 3, scope: { projectIds: [projectId], from: '2026-11-21', to: '2026-11-30', timeZone: 'UTC' }, pieceIds: [pieceId], prompt: 'Move to 2026-11-25' }, allowed));
    const proposal = value(await store.readWorkspace(null, allowed)).calendar!.conversations[0]!;
    expect(proposal.changes[0]!.next).toEqual({ kind: 'timed', date: '2026-11-24', time: '23:00', timeZone: 'America/New_York', instant: '2026-11-25T04:00:00.000Z', preparationDate: '2026-11-19' });
    expect(proposal.answer).toContain('2026-11-25 04:00 UTC');
    expect(proposal.answer).toContain('2026-11-24 23:00 America/New_York');
    value(await store.askCalendar({ expectedRevision: 4, scope: { projectIds: [projectId], from: '2026-11-21', to: '2026-11-30', timeZone: 'UTC' }, pieceIds: [], prompt: 'Which planned posts need review?' }, allowed));
    const question = value(await store.readWorkspace(null, allowed)).calendar!.conversations[1]!;
    expect(question.answer).toContain('Late post');
    expect(question.answer).toContain('2026-11-21 04:00 UTC');
    await store.dispose();
  });

});
