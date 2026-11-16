import { describe, expect, it } from 'vitest';
import { contract } from '../../../src/shared/contracts/content/contract';
import { calendar, planDetails } from '../../../src/shared/schemas/content';
import { isWire } from '../../../src/shared/contracts/wire';

const id = '00000000-0000-4000-8000-000000000001';
const date = { kind: 'date', date: '2026-11-20', preparationDate: null };
const timed = { kind: 'timed', date: '2026-11-01', time: '01:30', timeZone: 'America/New_York', instant: '2026-11-01T06:30:00.000Z', preparationDate: '2026-10-31' };
const at = '2026-11-16T00:00:00.000Z';
describe('calendar wire contract', () => {
  it('keeps date-only planning distinct from a fully specified timed intention', () => {
    expect(planDetails.parse(date)).toEqual(date);
    expect(planDetails.parse(timed)).toEqual(timed);
    expect(planDetails.safeParse({ ...date, time: '09:00' }).success).toBe(false);
    expect(planDetails.safeParse({ ...timed, instant: undefined }).success).toBe(false);
    expect(planDetails.safeParse({ ...date, date: '2026-02-30' }).success).toBe(false);
    expect(planDetails.safeParse({ ...timed, time: '24:00' }).success).toBe(false);
  });
  it('retains all plan and conversation states within the unchanged wire depth limit', () => {
    const value = calendar.parse({
      displayTimeZone: 'Australia/Sydney',
      plans: [{ id, pieceId: id, versions: [
        { id, details: timed, outcome: { kind: 'active' }, createdAt: at },
        { id, details: timed, outcome: { kind: 'fulfilled', publicationId: id }, createdAt: at },
      ] }],
      conversations: [{ id, scope: { projectIds: [id], from: '2026-11-01', to: '2026-11-30', timeZone: 'UTC' }, prompt: 'Move this piece', answer: 'Review the dates', changes: [{ pieceId: id, expectedPlanVersionId: id, previous: timed, next: date }], status: 'applied', appliedChanges: [{ pieceId: id, next: date }], createdAt: at }],
    });
    expect(isWire({ ok: true, value: { calendar: value } })).toBe(true);
    expect(isWire({ ok: true, value: { calendar: value } }, 100)).toBe(false);
  });
  it('bounds planning to explicit versioned business commands and rejects authority fields', () => {
    const input = { expectedRevision: 0, pieceId: id, expectedPlanVersionId: null, details: date };
    expect(contract.commands.savePlan.input.safeParse(input).success).toBe(true);
    expect(contract.commands.savePlan.input.safeParse({ ...input, owner: id }).success).toBe(false);
    expect(contract.commands.savePlan.input.safeParse({ ...input, expectedPlanVersionId: undefined }).success).toBe(false);
    expect(contract.commands.applyCalendarProposal.input.safeParse({ expectedRevision: 0, conversationId: id, edits: [] }).success).toBe(false);
    expect(contract.commands.recordPublication.input.safeParse({ expectedRevision: 0, pieceId: id, revisionId: id, publishedAt: '2026-11-21', reference: '', notes: '', plan: { planId: id } }).success).toBe(false);
  });
});
