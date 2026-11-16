import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
import type { Passage } from '../../../src/shared/schemas/content';
import type { Result } from '../../../src/shared/types/ipc';
import { approved, ready } from '../../../src/electron-main/features/content/editorial';
vi.mock('../../../src/electron-main/startup/delivery', () => ({ deliverApprovedText: async () => true }));
import { createStore } from '../../../src/electron-main/features/content/store';

const allowed = { isAuthorized: () => true };
const value = <T>(result: Result<T>): T => { if (!result.ok) throw new Error(result.error.code); return result.value; };
function fixture(passages: Passage[]) {
  let raw: string | null = null;
  const handle: ResourceHandle<'content.workspace'> = { [resourceHandleBrand]: { resource: 'content.workspace', invariant: v => v }, read: async () => raw, replace: async text => { raw = text; } };
  const services: ContentServices = {
    getAccount: () => ({ epoch: 0, configured: false, mode: 'device', email: '', aiAvailable: false }),
    signIn: async () => ({ ok: true, value: { status: 'signedIn' } }), signUp: async () => ({ ok: true, value: { status: 'checkEmail' } }), signOut: async () => ({ ok: true, value: { status: 'signedOut' } }), recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }), loadWorkspace: async () => ({ ok: true, value: null }), saveWorkspace: async () => ({ ok: true, value: null }), generate: async () => { throw new Error('unavailable'); }, dispose: () => {},
    processImport: async () => ({ passages, coverage: 'partial', limitations: 'Some speech unclear', durationSeconds: 30 }),
  };
  return { handle, services, raw: () => raw };
}
const passage = (text: string, page: number, uncertain = false): Passage => ({ id: randomUUID(), text, startSeconds: page * 5, endSeconds: page * 5 + 4, speaker: `Speaker ${page}`, uncertain, page });
async function setup(passages: Passage[]) {
  const f = fixture(passages), store = await createStore(f.handle, () => {}, f.services), importId = randomUUID();
  value(await store.beginImport({ expectedRevision: 0, importId, projectId: null, title: 'Interview', filename: 'a.wav', format: 'wav', byteLength: 3 }, allowed));
  value(await store.uploadImportChunk({ expectedRevision: 1, importId, offset: 0, base64: 'YWJj' }, allowed));
  value(await store.processImport({ expectedRevision: 2, importId }, allowed));
  let w = value(await store.readWorkspace(null, allowed));
  for (let n = 0; n < 50 && w.sources[0]!.import!.status === 'processing'; n++) { await new Promise(resolve => setTimeout(resolve, 1)); w = value(await store.readWorkspace(null, allowed)); }
  expect(w.sources[0]!.import!.status).toBe('partial');
  const captured = value(await store.captureIdea({ expectedRevision: w.revision, expectedAccountEpoch: 0, captureId: randomUUID(), text: 'Thought', title: '' }, allowed));
  return { f, store, importId, ideaId: captured.id!, sourceRevisionId: w.sources[0]!.revisionId!, revision: captured.revision };
}

it('keeps an imported excerpt reviewable through conversion, correction, restoration and restart', async () => {
  const passages = [passage('BEFORE sentinel', 1), passage('prefix selected middle suffix', 2, true), passage('AFTER sentinel', 3)];
  const { f, store, importId, ideaId, sourceRevisionId, revision } = await setup(passages);
  try {
    const excerpt = 'selected middle';
    const ref = value(await store.linkIdeaSource({ expectedRevision: revision, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 0, sourceId: importId, sourceRevisionId, excerpt }, allowed));
    const converted = value(await store.convertIdea({ expectedRevision: ref.revision, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 1, name: 'Project', sourceSelections: [{ referenceId: ref.id!, observedHeadRevisionId: sourceRevisionId }], fields: [] }, allowed));
    let w = value(await store.readWorkspace(null, allowed));
    const derived = w.sourceRevisions.find(x => x.provenance?.referenceId === ref.id)!;
    expect(derived.text).toBe(excerpt);
    expect(derived.imported).toMatchObject({ origin: 'automatic', coverage: 'partial', limitations: 'Some speech unclear', passages: [{ ...passages[1], text: excerpt }] });
    expect(w.sources.filter(x => x.import?.retained)).toHaveLength(1);
    expect(w.sources.find(x => x.id === derived.sourceId)!.import).toBeUndefined();
    const piece = value(await store.createPiece({ expectedRevision: w.revision, projectId: converted.id!, name: 'Post', channel: 'linkedin' }, allowed));
    const saved = value(await store.savePiece({ expectedRevision: piece.revision, pieceId: piece.id!, body: { channel: 'linkedin', segments: ['A supported post'] } }, allowed));
    const planned = value(await store.savePlan({ expectedRevision: saved.revision, pieceId: piece.id!, expectedPlanVersionId: null, details: { kind: 'date', date: '2026-11-20', preparationDate: null } }, allowed));
    const checks = { accuracy: true, support: true, clarity: true, voice: true, takeaway: true, action: true, format: true };
    const missing = value(await store.saveReview({ expectedRevision: planned.revision, pieceId: piece.id!, checks, questions: [], notes: '' }, allowed));
    expect((await store.approvePiece({ expectedRevision: missing.revision, pieceId: piece.id! }, allowed)).ok).toBe(false);
    const reviewed = value(await store.saveReview({ expectedRevision: missing.revision, pieceId: piece.id!, checks, questions: [], notes: '', supportingPassages: [{ sourceRevisionId: derived.id, passageId: passages[1]!.id, fidelity: true, suitability: true }] }, allowed));
    value(await store.approvePiece({ expectedRevision: reviewed.revision, pieceId: piece.id! }, allowed));
    w = value(await store.readWorkspace(null, allowed)); expect(approved(w, piece.id!)).toBe(true); expect(ready(w, piece.id!)).toBe(true);
    const plans = structuredClone(w.calendar!.plans);
    value(await store.correctImportPassage({ expectedRevision: w.revision, sourceId: importId, passageId: passages[1]!.id, text: 'Original changed', speaker: '', uncertain: false }, allowed));
    w = value(await store.readWorkspace(null, allowed)); expect(w.sourceRevisions.find(x => x.id === derived.id)).toEqual(derived);
    const fields = { sourceId: derived.sourceId, title: 'Renamed', kind: derived.kind, text: derived.text, reference: derived.reference, tags: [] };
    expect((await store.saveSource({ expectedRevision: w.revision, ...fields, text: 'Changed without passage correction' }, allowed)).ok).toBe(false);
    value(await store.saveSource({ expectedRevision: w.revision, ...fields }, allowed));
    w = value(await store.readWorkspace(null, allowed));
    const savedRevision = w.sourceRevisions.find(x => x.id === w.sources.find(x => x.id === derived.sourceId)!.revisionId)!;
    expect(savedRevision.imported).toEqual(derived.imported); expect(savedRevision.provenance).toEqual(derived.provenance);
    value(await store.correctImportPassage({ expectedRevision: w.revision, sourceId: derived.sourceId, passageId: passages[1]!.id, text: 'Corrected excerpt', speaker: 'Named', uncertain: false }, allowed));
    w = value(await store.readWorkspace(null, allowed));
    const corrected = w.sourceRevisions.find(x => x.id === w.sources.find(x => x.id === derived.sourceId)!.revisionId)!;
    expect(corrected.provenance).toEqual(derived.provenance); expect(corrected.imported?.origin).toBe('correction');
    expect(approved(w, piece.id!)).toBe(false); expect(ready(w, piece.id!)).toBe(false); expect(w.calendar!.plans).toEqual(plans);
    value(await store.restoreSource({ expectedRevision: w.revision, sourceId: derived.sourceId, revisionId: derived.id }, allowed));
    w = value(await store.readWorkspace(null, allowed));
    const restored = w.sourceRevisions.find(x => x.id === w.sources.find(x => x.id === derived.sourceId)!.revisionId)!;
    expect(restored.imported).toEqual(derived.imported); expect(restored.provenance).toEqual(derived.provenance); expect(w.calendar!.plans).toEqual(plans);
    await store.dispose();
    const reopened = await createStore({ ...f.handle }, () => {}, f.services);
    try { expect(value(await reopened.readWorkspace(null, allowed))).toEqual(w); expect(f.raw()!.match(/YWJj/g)).toHaveLength(1); } finally { await reopened.dispose(); }
  } finally { await store.dispose(); }
});

it('requires an explicit range for repeated imported text and retains the chosen locator', async () => {
  const passages = [passage('repeat', 1), passage('repeat', 2), passage('other', 3)];
  const { store, importId, ideaId, sourceRevisionId, revision } = await setup(passages);
  try {
    const input = { expectedRevision: revision, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 0, sourceId: importId, sourceRevisionId, excerpt: 'repeat' };
    expect((await store.linkIdeaSource(input, allowed)).ok).toBe(false);
    const linked = value(await store.linkIdeaSource({ ...input, selection: { start: 8, end: 14 } }, allowed));
    value(await store.convertIdea({ expectedRevision: linked.revision, expectedAccountEpoch: 0, ideaId, expectedIdeaVersion: 1, name: 'Project', sourceSelections: [{ referenceId: linked.id!, observedHeadRevisionId: sourceRevisionId }], fields: [] }, allowed));
    const w = value(await store.readWorkspace(null, allowed));
    expect(w.sourceRevisions.find(x => x.provenance?.referenceId === linked.id)!.imported!.passages).toEqual([passages[1]]);
  } finally { await store.dispose(); }
});
