import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
import type { Passage } from '../../../src/shared/schemas/content';
import type { Result } from '../../../src/shared/types/ipc';
vi.mock('../../../src/electron-main/startup/delivery', () => ({ deliverApprovedText: async () => true }));
import { createStore } from '../../../src/electron-main/features/content/store';
const allowed = { isAuthorized: () => true };
const value = <T>(r: Result<T>): T => { if (!r.ok) throw new Error(r.error.code); return r.value; };
const passage = (): Passage => ({ id: randomUUID(), text: 'Original wording', startSeconds: 1, endSeconds: 2, speaker: 'Speaker 1', uncertain: false, page: null });
function fixture(processImport: (input: { signal: AbortSignal }) => Promise<{ passages: Passage[]; coverage: 'complete'; limitations: string; durationSeconds: number | null }>) {
  let raw: string | null = null;
  const handle: ResourceHandle<'content.workspace'> = { [resourceHandleBrand]: { resource: 'content.workspace', invariant: v => v }, read: async () => raw, replace: async text => { raw = text; } };
  const services: ContentServices & { processImport: typeof processImport } = {
    getAccount: () => ({ epoch: 0, configured: false, mode: 'device', email: '', aiAvailable: false }),
    signIn: async () => ({ ok: true, value: { status: 'signedIn' } }), signUp: async () => ({ ok: true, value: { status: 'checkEmail' } }), signOut: async () => ({ ok: true, value: { status: 'signedOut' } }), recoverAccount: async () => ({ ok: true, value: { status: 'checkEmail' } }), loadWorkspace: async () => ({ ok: true, value: null }), saveWorkspace: async () => ({ ok: true, value: null }), generate: async () => { throw new Error('unavailable'); }, dispose: () => {}, processImport,
  };
  return { handle, services };
}
async function settle(store: Awaited<ReturnType<typeof createStore>>, id: string) {
  for (let n = 0; n < 50; n++) { const w = value(await store.readWorkspace(null, allowed)); const source = w.sources.find(x => x.id === id)!; if (source.import?.status !== 'processing') return { w, source }; await new Promise(resolve => setTimeout(resolve, 1)); }
  throw new Error('processing did not settle');
}
describe('import owner', () => {
  it('reuses an imported source across projects and retains the original when one project is archived', async () => {
    const f = fixture(async () => ({ passages: [passage()], coverage: 'complete', limitations: '', durationSeconds: 2 }));
    const store = await createStore(f.handle, () => {}, f.services);
    const first = value(await store.createProject({ expectedRevision: 0, name: 'First' }, allowed));
    const second = value(await store.createProject({ expectedRevision: first.revision, name: 'Second' }, allowed));
    const id = randomUUID();
    const begun = value(await store.beginImport({ expectedRevision: second.revision, importId: id, projectId: first.id!, title: 'Shared recording', filename: 'recording.wav', format: 'wav', byteLength: 3 }, allowed));
    const uploaded = value(await store.uploadImportChunk({ expectedRevision: begun.revision, importId: id, offset: 0, base64: 'YWJj' }, allowed));
    value(await store.processImport({ expectedRevision: uploaded.revision, importId: id }, allowed));
    const imported = await settle(store, id);
    const linked = value(await store.linkSource({ expectedRevision: imported.w.revision, projectId: second.id!, sourceId: id, linked: true }, allowed));
    value(await store.archiveProject({ expectedRevision: linked.revision, projectId: first.id! }, allowed));
    const after = value(await store.readWorkspace(null, allowed));
    expect(after.projects.find(project => project.id === first.id)).toMatchObject({ archived: true, sourceIds: [id] });
    expect(after.projects.find(project => project.id === second.id)).toMatchObject({ archived: false, sourceIds: [id] });
    expect(after.sources.find(source => source.id === id)?.revisionId).toBe(imported.source.revisionId);
    expect(after.sourceRevisions).toEqual(imported.w.sourceRevisions);
    expect(value(await store.readOriginalChunk({ sourceId: id, offset: 0 }, allowed)).base64).toBe('YWJj');
    await store.dispose();
  });
  it('retains bytes once, replays chunks, corrects passages and adopts a separate candidate', async () => {
    const f = fixture(async () => ({ passages: [passage()], coverage: 'complete', limitations: '', durationSeconds: 2 }));
    const store = await createStore(f.handle, () => {}, f.services); const id = randomUUID();
    value(await store.beginImport({ expectedRevision: 0, importId: id, projectId: null, title: 'Interview', filename: 'a.wav', format: 'wav', byteLength: 3 }, allowed));
    value(await store.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, allowed));
    expect(value(await store.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, allowed)).revision).toBe(2);
    expect(value(await store.readOriginalChunk({ sourceId: id, offset: 0 }, allowed)).base64).toBe('YWJj');
    value(await store.processImport({ expectedRevision: 2, importId: id }, allowed));
    const first = await settle(store, id); const prior = first.source.revisionId!; const original = first.w.sourceRevisions.find(x => x.id === prior)!;
    value(await store.correctImportPassage({ expectedRevision: first.w.revision, sourceId: id, passageId: original.imported!.passages[0]!.id, text: 'Corrected', speaker: 'Named', uncertain: false }, allowed));
    const corrected = value(await store.readWorkspace(null, allowed)); const current = corrected.sources[0]!.revisionId!;
    expect(corrected.sourceRevisions.find(x => x.id === current)!.imported!.passages[0]!.startSeconds).toBe(1);
    expect(corrected.sourceRevisions.find(x => x.id === prior)!.imported!.passages[0]!.text).toBe('Original wording');
    value(await store.reprocessImport({ expectedRevision: corrected.revision, importId: id }, allowed));
    const candidate = await settle(store, id); expect(candidate.source.revisionId).toBe(current); expect(candidate.source.import!.candidateRevisionId).toBeTruthy();
    value(await store.adoptImportResult({ expectedRevision: candidate.w.revision, importId: id, expectedSourceRevisionId: current, candidateRevisionId: candidate.source.import!.candidateRevisionId! }, allowed));
    const final = value(await store.readWorkspace(null, allowed)); expect(final.sourceRevisions.find(x => x.id === current)!.text).toBe('Corrected'); expect(final.sources[0]!.revisionId).not.toBe(current);
    await store.dispose();
  });
  it('saves the retained original through the scoped export operation', async () => {
    let written = ''; const f = fixture(async () => ({ passages: [passage()], coverage: 'complete', limitations: '', durationSeconds: null }));
    const store = await createStore(f.handle, () => {}, f.services, undefined, undefined, async (_filename, bytes, perform) => { await perform(async () => { written = Buffer.from(bytes).toString(); }); return true; });
    const id = randomUUID(); value(await store.beginImport({ expectedRevision: 0, importId: id, projectId: null, title: 'Text', filename: 'a.txt', format: 'txt', byteLength: 3 }, allowed));
    value(await store.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, allowed));
    const exportId = randomUUID(); expect(value(await store.saveOriginal({ sourceId: id, exportId }, allowed)).status).toBe('pending');
    for (let n = 0; n < 50 && !written; n++) await new Promise(resolve => setTimeout(resolve, 1));
    expect(written).toBe('abc'); expect(value(await store.getExportStatus({ exportId }, allowed)).status).toBe('completed');
    expect(value(await store.readWorkspace(null, allowed)).deliveries).toHaveLength(0); await store.dispose();
  });
  it('requires passage fidelity and suitability before approval and preserves publication after correction', async () => {
    const f = fixture(async () => ({ passages: [passage()], coverage: 'complete', limitations: '', durationSeconds: 2 })); const store = await createStore(f.handle, () => {}, f.services);
    const projectId = value(await store.createProject({ expectedRevision: 0, name: 'Project' }, allowed)).id!; const id = randomUUID();
    value(await store.beginImport({ expectedRevision: 1, importId: id, projectId, title: 'Interview', filename: 'a.wav', format: 'wav', byteLength: 3 }, allowed));
    value(await store.uploadImportChunk({ expectedRevision: 2, importId: id, offset: 0, base64: 'YWJj' }, allowed)); value(await store.processImport({ expectedRevision: 3, importId: id }, allowed));
    const imported = await settle(store, id); const sourceRevisionId = imported.source.revisionId!; const passageId = imported.w.sourceRevisions.find(x => x.id === sourceRevisionId)!.imported!.passages[0]!.id;
    const piece = value(await store.createPiece({ expectedRevision: imported.w.revision, projectId, name: 'Post', channel: 'linkedin' }, allowed));
    const saved = value(await store.savePiece({ expectedRevision: piece.revision, pieceId: piece.id!, body: { channel: 'linkedin', segments: ['A supported post'] } }, allowed));
    const checks = { accuracy: true, support: true, clarity: true, voice: true, takeaway: true, action: true, format: true };
    const missing = value(await store.saveReview({ expectedRevision: saved.revision, pieceId: piece.id!, checks, questions: [], notes: '' }, allowed));
    expect((await store.approvePiece({ expectedRevision: missing.revision, pieceId: piece.id! }, allowed)).ok).toBe(false);
    const reviewed = value(await store.saveReview({ expectedRevision: missing.revision, pieceId: piece.id!, checks, questions: [], notes: '', supportingPassages: [{ sourceRevisionId, passageId, fidelity: true, suitability: true }] }, allowed));
    const approved = value(await store.approvePiece({ expectedRevision: reviewed.revision, pieceId: piece.id! }, allowed));
    const current = value(await store.readWorkspace(null, allowed)); const pieceRevisionId = current.pieces[0]!.revisionId;
    const published = value(await store.recordPublication({ expectedRevision: approved.revision, pieceId: piece.id!, revisionId: pieceRevisionId, publishedAt: '2026-01-01', reference: '', notes: '' }, allowed));
    value(await store.correctImportPassage({ expectedRevision: published.revision, sourceId: id, passageId, text: 'Correction', speaker: '', uncertain: false }, allowed));
    const after = value(await store.readWorkspace(null, allowed)); expect(after.publications[0]!.body.segments).toEqual(['A supported post']); expect(after.pieces[0]!.revisionId).toBe(pieceRevisionId);
    expect((await store.approvePiece({ expectedRevision: after.revision, pieceId: piece.id! }, allowed)).ok).toBe(false); await store.dispose();
  });
  it('marks a device processing attempt interrupted after restart and retries without duplicating the source', async () => {
    let pending = true; const f = fixture(async () => { if (pending) return new Promise(() => {}); return { passages: [passage()], coverage: 'complete', limitations: '', durationSeconds: null }; });
    const first = await createStore(f.handle, () => {}, f.services); const id = randomUUID();
    value(await first.beginImport({ expectedRevision: 0, importId: id, projectId: null, title: 'Text', filename: 'a.txt', format: 'txt', byteLength: 3 }, allowed));
    value(await first.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, allowed)); value(await first.processImport({ expectedRevision: 2, importId: id }, allowed)); await first.dispose();
    pending = false; const second = await createStore({ ...f.handle }, () => {}, f.services); const restored = value(await second.readWorkspace(null, allowed));
    expect(restored.sources[0]!.import!.status).toBe('interrupted'); value(await second.retryImport({ expectedRevision: restored.revision, importId: id }, allowed));
    const done = await settle(second, id); expect(done.w.sources).toHaveLength(1); expect(done.source.import!.status).toBe('completed'); await second.dispose();
  });
  it('rejects a late result after account authority changes', async () => {
    let resolve!: (value: { passages: Passage[]; coverage: 'complete'; limitations: string; durationSeconds: number | null }) => void;
    const f = fixture(() => new Promise(r => { resolve = r; })); let epoch = 0;
    f.services.getAccount = () => ({ epoch, configured: false, mode: 'device', email: '', aiAvailable: false });
    const store = await createStore(f.handle, () => {}, f.services); const id = randomUUID();
    value(await store.beginImport({ expectedRevision: 0, importId: id, projectId: null, title: 'Text', filename: 'a.txt', format: 'txt', byteLength: 3 }, allowed));
    value(await store.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, allowed)); value(await store.processImport({ expectedRevision: 2, importId: id }, allowed));
    epoch++; value(await store.readWorkspace(null, allowed)); resolve({ passages: [passage()], coverage: 'complete', limitations: '', durationSeconds: null });
    await new Promise(r => setTimeout(r, 5)); expect(value(await store.readWorkspace(null, allowed)).sources).toHaveLength(0); await store.dispose();
  });
  it('does not interrupt another account client when opening or closing', async () => {
    const f = fixture(() => new Promise(() => {})); let remote: import('../../../src/shared/schemas/content').Workspace | null = null;
    f.services.getAccount = () => ({ epoch: 1, configured: true, mode: 'account', email: 'owner@example.com', aiAvailable: false });
    f.services.loadWorkspace = async () => ({ ok: true, value: remote ? structuredClone(remote) : null });
    f.services.saveWorkspace = async (w, expected) => { if ((remote?.revision ?? 0) !== expected) return { ok: false, error: { code: 'CONFLICT', message: '', requestId: '' } }; remote = structuredClone(w); return { ok: true, value: null }; };
    const first = await createStore(f.handle, () => {}, f.services); const id = randomUUID();
    value(await first.beginImport({ expectedRevision: 0, importId: id, projectId: null, title: 'Text', filename: 'a.txt', format: 'txt', byteLength: 3 }, allowed));
    value(await first.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, allowed)); value(await first.processImport({ expectedRevision: 2, importId: id }, allowed));
    const observer = await createStore({ ...f.handle }, () => {}, f.services); expect(value(await observer.readWorkspace(null, allowed)).sources[0]!.import!.status).toBe('processing');
    await observer.dispose(); expect(value(await first.readWorkspace(null, allowed)).sources[0]!.import!.status).toBe('processing'); await first.dispose();
  });
  it('blocks a delayed original save after an account change', async () => {
    let resume!: () => void; let wrote = false; let epoch = 0; const f = fixture(async () => ({ passages: [passage()], coverage: 'complete', limitations: '', durationSeconds: null }));
    f.services.getAccount = () => ({ epoch, configured: false, mode: 'device', email: '', aiAvailable: false });
    const store = await createStore(f.handle, () => {}, f.services, undefined, undefined, async (_filename, _bytes, perform) => { await new Promise<void>(r => { resume = r; }); await perform(async () => { wrote = true; }); return true; });
    const id = randomUUID(); value(await store.beginImport({ expectedRevision: 0, importId: id, projectId: null, title: 'Text', filename: 'a.txt', format: 'txt', byteLength: 3 }, allowed));
    value(await store.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, allowed)); const exportId = randomUUID();
    value(await store.saveOriginal({ sourceId: id, exportId }, allowed)); epoch++; value(await store.readWorkspace(null, allowed)); resume(); await new Promise(r => setTimeout(r, 5)); expect(wrote).toBe(false); await store.dispose();
  });
  it('returns normalized audio and rejects audio prepared after an account change', async () => {
    const f = fixture(async () => ({ passages: [passage()], coverage: 'complete', limitations: '', durationSeconds: 2 })); let epoch = 0; let finish!: (v: { audio: Uint8Array; mime: string; durationSeconds: number }) => void; let delayed = false;
    f.services.getAccount = () => ({ epoch, configured: false, mode: 'device', email: '', aiAvailable: false });
    f.services.prepareImportAudio = async () => delayed ? new Promise(r => { finish = r; }) : ({ audio: Buffer.from('normalized'), mime: 'audio/mp4', durationSeconds: 2 });
    const store = await createStore(f.handle, () => {}, f.services); const id = randomUUID();
    value(await store.beginImport({ expectedRevision: 0, importId: id, projectId: null, title: 'Movie', filename: 'a.mov', format: 'mov', byteLength: 3 }, allowed));
    value(await store.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, allowed));
    const audio = value(await store.readImportAudioChunk({ sourceId: id, offset: 0 }, allowed)); expect(Buffer.from(audio.base64, 'base64').toString()).toBe('normalized'); expect(audio.mime).toBe('audio/mp4');
    const id2 = randomUUID(); value(await store.beginImport({ expectedRevision: 2, importId: id2, projectId: null, title: 'Movie 2', filename: 'b.mov', format: 'mov', byteLength: 3 }, allowed));
    value(await store.uploadImportChunk({ expectedRevision: 3, importId: id2, offset: 0, base64: 'ZGVm' }, allowed)); delayed = true;
    const pending = store.readImportAudioChunk({ sourceId: id2, offset: 0 }, allowed); await new Promise(r => setTimeout(r, 0)); epoch++; finish({ audio: Buffer.from('private'), mime: 'audio/mp4', durationSeconds: 2 });
    const result = await pending; expect(result.ok).toBe(false); if (!result.ok) expect(result.error.code).toBe('FORBIDDEN'); await store.dispose();
  });
  it('persists cancellation before ignoring a late processing result', async () => {
    let resolve!: (value: { passages: Passage[]; coverage: 'complete'; limitations: string; durationSeconds: number | null }) => void;
    const f = fixture(() => new Promise(r => { resolve = r; })); const store = await createStore(f.handle, () => {}, f.services); const id = randomUUID();
    value(await store.beginImport({ expectedRevision: 0, importId: id, projectId: null, title: 'Text', filename: 'a.txt', format: 'txt', byteLength: 3 }, allowed));
    value(await store.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, allowed));
    value(await store.processImport({ expectedRevision: 2, importId: id }, allowed));
    value(await store.cancelImport({ expectedRevision: 3, importId: id }, allowed));
    resolve({ passages: [passage()], coverage: 'complete', limitations: '', durationSeconds: null });
    await new Promise(r => setTimeout(r, 5)); const w = value(await store.readWorkspace(null, allowed)); expect(w.sources[0]!.import!.status).toBe('cancelled'); expect(w.sources[0]!.revisionId).toBeNull(); expect(w.sourceRevisions).toHaveLength(0);
    await store.dispose();
  });
  it('records two-client unrelated cloud write during import completion', async () => {
    let resolve!: (v: { passages: Passage[]; coverage: 'complete'; limitations: string; durationSeconds: number | null }) => void;
    const f = fixture(() => new Promise(r => { resolve = r; })); let remote: import('../../../src/shared/schemas/content').Workspace | null = null;
    f.services.getAccount = () => ({ epoch: 1, configured: true, mode: 'account', email: 'owner@example.com', aiAvailable: false });
    f.services.loadWorkspace = async () => ({ ok: true, value: remote ? structuredClone(remote) : null });
    f.services.saveWorkspace = async (w, expected) => { if ((remote?.revision ?? 0) !== expected) return { ok: false, error: { code: 'CONFLICT', message: '', requestId: '' } }; remote = structuredClone(w); return { ok: true, value: null }; };
    const first = await createStore(f.handle, () => {}, f.services); const id = randomUUID();
    value(await first.beginImport({ expectedRevision: 0, importId: id, projectId: null, title: 'Text', filename: 'a.txt', format: 'txt', byteLength: 3 }, allowed));
    value(await first.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, allowed));
    value(await first.processImport({ expectedRevision: 2, importId: id }, allowed));
    const second = await createStore({ ...f.handle }, () => {}, f.services);
    value(await second.createProject({ expectedRevision: 3, name: 'Unrelated project' }, allowed));
    resolve({ passages: [passage()], coverage: 'complete', limitations: '', durationSeconds: null });
    await new Promise(r => setTimeout(r, 30));
    const after = value(await first.readWorkspace(null, allowed));
    await first.dispose(); await second.dispose();
    expect(after.sources[0]!.import!.status).toBe('completed');
  });
  it('records revoked-window original save after dialog resolves', async () => {
    let resume!: () => void; let wrote = false; let authorized = true;
    const c = { isAuthorized: () => authorized };
    const f = fixture(async () => ({ passages: [passage()], coverage: 'complete', limitations: '', durationSeconds: null }));
    const store = await createStore(f.handle, () => {}, f.services, undefined, undefined, async (_filename, _bytes, perform) => { await new Promise<void>(r => { resume = r; }); await perform(async () => { wrote = true; }); return true; });
    const id = randomUUID(); value(await store.beginImport({ expectedRevision: 0, importId: id, projectId: null, title: 'Text', filename: 'a.txt', format: 'txt', byteLength: 3 }, c));
    value(await store.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, c));
    const exportId = randomUUID(); value(await store.saveOriginal({ sourceId: id, exportId }, c));
    authorized = false; resume(); await new Promise(r => setTimeout(r, 30));
    await store.dispose(); expect(wrote).toBe(false);
  });
  it('reconciles provider failure after a concurrent cloud edit', async () => {
    let reject!: (reason: Error) => void; const f = fixture(() => new Promise((_resolve, r) => { reject = r; })); let remote: import('../../../src/shared/schemas/content').Workspace | null = null;
    f.services.getAccount = () => ({ epoch: 1, configured: true, mode: 'account', email: 'owner@example.com', aiAvailable: false });
    f.services.loadWorkspace = async () => ({ ok: true, value: remote ? structuredClone(remote) : null });
    f.services.saveWorkspace = async (w, expected) => { if ((remote?.revision ?? 0) !== expected) return { ok: false, error: { code: 'CONFLICT', message: '', requestId: '' } }; remote = structuredClone(w); return { ok: true, value: null }; };
    const first = await createStore(f.handle, () => {}, f.services); const id = randomUUID();
    value(await first.beginImport({ expectedRevision: 0, importId: id, projectId: null, title: 'Text', filename: 'a.txt', format: 'txt', byteLength: 3 }, allowed)); value(await first.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, allowed)); value(await first.processImport({ expectedRevision: 2, importId: id }, allowed));
    const second = await createStore({ ...f.handle }, () => {}, f.services); value(await second.createProject({ expectedRevision: 3, name: 'Other' }, allowed)); reject(new Error('noText'));
    const after = await settle(first, id); expect(after.source.import!.status).toBe('failed'); expect(after.source.import!.error).toBe('noText'); expect(after.w.projects).toHaveLength(1); await first.dispose(); await second.dispose();
  });
  it('shows a recoverable interruption after repeated cloud conflicts', async () => {
    let resolve!: (v: { passages: Passage[]; coverage: 'complete'; limitations: string; durationSeconds: number | null }) => void;
    const f = fixture(() => new Promise(r => { resolve = r; })); let remote: import('../../../src/shared/schemas/content').Workspace | null = null; let block = false;
    f.services.getAccount = () => ({ epoch: 1, configured: true, mode: 'account', email: 'owner@example.com', aiAvailable: false });
    f.services.loadWorkspace = async () => ({ ok: true, value: remote ? structuredClone(remote) : null });
    f.services.saveWorkspace = async (w, expected) => { if (block || (remote?.revision ?? 0) !== expected) return { ok: false, error: { code: 'CONFLICT', message: '', requestId: '' } }; remote = structuredClone(w); return { ok: true, value: null }; };
    const store = await createStore(f.handle, () => {}, f.services); const id = randomUUID();
    value(await store.beginImport({ expectedRevision: 0, importId: id, projectId: null, title: 'Text', filename: 'a.txt', format: 'txt', byteLength: 3 }, allowed)); value(await store.uploadImportChunk({ expectedRevision: 1, importId: id, offset: 0, base64: 'YWJj' }, allowed)); value(await store.processImport({ expectedRevision: 2, importId: id }, allowed));
    block = true; resolve({ passages: [passage()], coverage: 'complete', limitations: '', durationSeconds: null });
    const after = await settle(store, id); expect(after.source.import!.status).toBe('interrupted'); expect(after.source.revisionId).toBeNull(); block = false; await store.dispose();
  });

});
