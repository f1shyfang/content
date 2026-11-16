import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
import type { Result } from '../../../src/shared/types/ipc';
import { processImportedFile } from '../../../src/electron-main/features/content/import-processing';
import { approved, ready } from '../../../src/electron-main/features/content/editorial';
vi.mock('../../../src/electron-main/startup/delivery', () => ({ deliverApprovedText: async () => true }));
import { createStore } from '../../../src/electron-main/features/content/store';

const allowed = { isAuthorized: () => true };
const value = <T>(result: Result<T>): T => { if (!result.ok) throw new Error(result.error.code); return result.value; };

it('keeps calendar approval, publication and history consistent with imported passage reviews', async () => {
  let raw: string | null = null;
  const handle: ResourceHandle<'content.workspace'> = { [resourceHandleBrand]: { resource: 'content.workspace', invariant: v => v }, read: async () => raw, replace: async text => { raw = text; } };
  const services: ContentServices = {
    getAccount: () => ({ epoch: 0, configured: false, mode: 'device', email: '', aiAvailable: false }),
    signIn: async () => ({ ok: true, value: { status: 'signedIn' } }), signUp: async () => ({ ok: true, value: { status: 'checkEmail' } }), signOut: async () => ({ ok: true, value: { status: 'signedOut' } }), recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }), loadWorkspace: async () => ({ ok: true, value: null }), saveWorkspace: async () => ({ ok: true, value: null }), generate: async () => { throw new Error('unavailable'); }, dispose: () => {},
    processImport: ({ bytes, format, signal }) => processImportedFile(bytes, format, signal, async () => { throw new Error('unexpected transcription'); }),
  };
  const store = await createStore(handle, () => {}, services);
  try {
    const project = value(await store.createProject({ expectedRevision: 0, name: 'Project' }, allowed));
    const importId = randomUUID();
    const text = 'The team tested a new format.';
    const begun = value(await store.beginImport({ expectedRevision: project.revision, importId, projectId: project.id!, title: 'Notes', filename: 'notes.txt', format: 'txt', byteLength: Buffer.byteLength(text) }, allowed));
    const uploaded = value(await store.uploadImportChunk({ expectedRevision: begun.revision, importId, offset: 0, base64: Buffer.from(text).toString('base64') }, allowed));
    value(await store.processImport({ expectedRevision: uploaded.revision, importId }, allowed));
    let w = value(await store.readWorkspace(null, allowed));
    for (let n = 0; n < 50 && w.sources[0]!.import!.status === 'processing'; n++) {
      await new Promise(resolve => setTimeout(resolve, 1));
      w = value(await store.readWorkspace(null, allowed));
    }
    expect(w.sources[0]!.import!.status).toBe('partial');
    const sourceRevisionId = w.sources[0]!.revisionId!;
    const passage = w.sourceRevisions.find(revision => revision.id === sourceRevisionId)!.imported!.passages[0]!;
    expect(passage.text).toBe(text);
    const piece = value(await store.createPiece({ expectedRevision: w.revision, projectId: project.id!, name: 'Post', channel: 'linkedin' }, allowed));
    const saved = value(await store.savePiece({ expectedRevision: piece.revision, pieceId: piece.id!, body: { channel: 'linkedin', segments: ['The team tested a new format.'] } }, allowed));
    const planned = value(await store.savePlan({ expectedRevision: saved.revision, pieceId: piece.id!, expectedPlanVersionId: null, details: { kind: 'date', date: '2026-11-20', preparationDate: null } }, allowed));
    const checks = { accuracy: true, support: true, clarity: true, voice: true, takeaway: true, action: true, format: true };
    const missing = value(await store.saveReview({ expectedRevision: planned.revision, pieceId: piece.id!, checks, questions: [], notes: '' }, allowed));
    expect((await store.approvePiece({ expectedRevision: missing.revision, pieceId: piece.id! }, allowed)).ok).toBe(false);
    const scope = { projectIds: [project.id!], from: '2026-11-01', to: '2026-11-30', timeZone: 'UTC' };
    value(await store.askCalendar({ expectedRevision: missing.revision, scope, pieceIds: [], prompt: 'Which planned pieces need review?' }, allowed));
    w = value(await store.readWorkspace(null, allowed));
    expect(w.calendar!.conversations.at(-1)!.answer).toContain('Post');
    const incomplete = value(await store.saveReview({ expectedRevision: w.revision, pieceId: piece.id!, checks, questions: [], notes: '', supportingPassages: [{ sourceRevisionId, passageId: passage.id, fidelity: true, suitability: false }] }, allowed));
    expect((await store.approvePiece({ expectedRevision: incomplete.revision, pieceId: piece.id! }, allowed)).ok).toBe(false);
    const reviewed = value(await store.saveReview({ expectedRevision: incomplete.revision, pieceId: piece.id!, checks, questions: [], notes: '', supportingPassages: [{ sourceRevisionId, passageId: passage.id, fidelity: true, suitability: true }] }, allowed));
    value(await store.approvePiece({ expectedRevision: reviewed.revision, pieceId: piece.id! }, allowed));
    w = value(await store.readWorkspace(null, allowed));
    expect(approved(w, piece.id!)).toBe(true);
    expect(ready(w, piece.id!)).toBe(true);
    const pieceRevisionId = w.pieces[0]!.revisionId;
    value(await store.recordPublication({ expectedRevision: w.revision, pieceId: piece.id!, revisionId: pieceRevisionId, publishedAt: '2026-11-19', reference: '', notes: '' }, allowed));
    w = value(await store.readWorkspace(null, allowed));
    expect(approved(w, piece.id!)).toBe(true);
    expect(ready(w, piece.id!)).toBe(false);
    value(await store.askCalendar({ expectedRevision: w.revision, scope, pieceIds: [], prompt: 'Which planned pieces are approved?' }, allowed));
    w = value(await store.readWorkspace(null, allowed));
    expect(w.calendar!.conversations.at(-1)!.answer).toContain('Post');
    const plans = structuredClone(w.calendar!.plans);
    const publications = structuredClone(w.publications);
    const approvals = structuredClone(w.approvals);
    value(await store.correctImportPassage({ expectedRevision: w.revision, sourceId: importId, passageId: passage.id, text: 'The team tried a new format.', speaker: '', uncertain: false }, allowed));
    w = value(await store.readWorkspace(null, allowed));
    expect(approved(w, piece.id!)).toBe(false);
    expect(ready(w, piece.id!)).toBe(false);
    expect(w.calendar!.plans).toEqual(plans);
    expect(w.publications).toEqual(publications);
    expect(w.approvals).toEqual(approvals);
    expect(w.sourceRevisions.find(revision => revision.id === sourceRevisionId)!.imported!.passages[0]!.text).toBe(text);
    value(await store.askCalendar({ expectedRevision: w.revision, scope, pieceIds: [], prompt: 'Which planned pieces need review?' }, allowed));
    w = value(await store.readWorkspace(null, allowed));
    expect(w.calendar!.conversations.at(-1)!.answer).toContain('Post');
  } finally { await store.dispose(); }
});
