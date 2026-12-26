import { describe, expect, it } from 'vitest';
import {
  applyTarget, beginSubmission, editDraft, finishSubmission, matchingPublications, newPublication,
  planChanged, possibleMatches, revisionLabel, submissionIssue, updatePiece,
} from '../../../src/electron-renderer/features/content/publication-model';
import type { PublicationDraft } from '../../../src/electron-renderer/features/content/publication-model';
import type { Workspace } from '../../../src/shared/schemas/content';

const now = '2026-12-31T00:00:00.000Z';
const plan = { planId: 'plan', expectedPlanVersionId: 'v1' };
const publication = {
  id: 'old', pieceId: 'A', revisionId: 'revA', publishedAt: '2024-02-29', reference: 'https://example.org/a',
  recordedAt: now, body: { channel: 'linkedin', segments: ['Saved text'] }, notes: 'Other notes',
} satisfies Workspace['publications'][number];
function draft() {
  return editDraft(newPublication(), {
    revisionId: 'revA', publishedAt: publication.publishedAt, reference: publication.reference, notes: 'Keep A', plan,
  });
}
describe('piece-specific publication records', () => {
  it('retains A while submitting B, clears only B on its receipt and never inherits the old plan', () => {
    let entries = new Map<string, PublicationDraft>();
    entries = updatePiece(entries, 'A', draft);
    const a = entries.get('A')!;
    entries = updatePiece(entries, 'B', item => editDraft(item, { revisionId: 'revB', notes: 'B' }));
    expect(entries.get('B')?.fields).toMatchObject({ plan: null, publishedAt: '', reference: '' });
    const submitted = beginSubmission(entries.get('B')!, [], 2)!;
    entries = updatePiece(entries, 'B', () => submitted);
    entries = updatePiece(entries, 'A', item => editDraft(item, { notes: 'Changed A' }));
    entries = updatePiece(entries, 'B', item => finishSubmission(item, submitted, { kind: 'saved', id: 'receipt' }));
    expect(entries.get('A')?.fields).toEqual({ ...a.fields, notes: 'Changed A' });
    expect(entries.get('B')).toMatchObject({ status: { kind: 'saved', id: 'receipt' }, fields: newPublication().fields });
    expect(beginSubmission(entries.get('B')!, [], 4)).toBeNull();
    expect(newPublication().fields.plan).toBeNull();
  });
  it('rejects missing or foreign revisions, invalid dates, malformed links and stale plan identity or version', () => {
    const fields = draft().fields;
    const check = (override: Partial<typeof fields>) => submissionIssue({ ...fields, ...override }, ['revA'], plan);
    expect(check({})).toBeNull();
    expect(check({ revisionId: '' })).toBeTruthy();
    expect(check({ revisionId: 'revB' })).toBeTruthy();
    for (const publishedAt of ['', '2025-02-29', '2024-11-31', '2024-01-01T00:00:00Z']) expect(check({ publishedAt })).toBeTruthy();
    expect(check({ reference: 'missing-scheme.example' })).toBeTruthy();
    expect(planChanged(plan, null)).toBe(true);
    expect(check({ plan: { ...plan, planId: 'other' } })).toBeTruthy();
    expect(check({ plan: { ...plan, expectedPlanVersionId: 'v2' } })).toBeTruthy();
    expect(check({ plan: null })).toBeNull();
  });
  it('matches only the same piece, revision, date and reference even when notes changed', () => {
    const others = [{ pieceId: 'B' }, { revisionId: 'revB' }, { publishedAt: '2024-02-28' }, { reference: '' }];
    expect(matchingPublications([publication, ...others.map(diff => ({ ...publication, ...diff }))], 'A', draft().fields)).toEqual([publication]);
  });
  it('requires a successful fresh read and a user decision on an uncertain save', () => {
    const first = draft();
    const pending = beginSubmission(first, [publication], 2)!;
    expect(beginSubmission(pending, [], 3)).toBeNull();
    const late = { ...publication, id: 'late' };
    const unknown = finishSubmission(pending, pending, { kind: 'unknown', afterRead: 4 });
    expect(unknown.fields).toEqual(first.fields);
    expect(possibleMatches(unknown, [publication, late], 'A', 4, false)).toBeNull();
    expect(possibleMatches(unknown, [publication, late], 'A', 5, true)).toBeNull();
    expect(possibleMatches(unknown, [publication, late], 'A', 5, false)).toEqual([late]);
    expect(possibleMatches(unknown, [publication], 'A', 5, false)).toEqual([]);
    expect(beginSubmission(unknown, [], 5)).toBeNull();
    expect(finishSubmission(unknown, pending, { kind: 'saved', id: 'late' })).toBe(unknown);
  });
  it('retains the draft after a conflict and only permits deliberate resubmission', () => {
    const first = draft();
    const pending = beginSubmission(first, [], 1)!;
    const result = finishSubmission(pending, pending, { kind: 'editing', message: 'Conflict' });
    expect(result.fields).toEqual(first.fields);
    expect(result.status).toEqual({ kind: 'editing', message: 'Conflict' });
  });
  it('distinguishes equal timestamps and protects a different selected revision on activation', () => {
    expect(revisionLabel({ id: '12345678', createdAt: now })).not.toBe(revisionLabel({ id: '87654321', createdAt: now }));
    const incoming = applyTarget(newPublication(), 'revA');
    expect(incoming.fields.revisionId).toBe('revA');
    const existing = draft();
    const proposed = applyTarget(existing, 'revB');
    expect(proposed.fields).toEqual(existing.fields);
    expect(proposed.requestedRevisionId).toBe('revB');
    expect(applyTarget(existing, 'revA').fields).toEqual(existing.fields);
  });
});
