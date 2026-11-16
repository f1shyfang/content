import { describe, expect, it } from 'vitest';
import type { Workspace } from '../../../src/shared/schemas/content';
import { acceptsSnapshot, acknowledgeDraft, editDraft, nextEpoch, readyPieces } from '../../../src/electron-renderer/features/content/model';

const now = '2026-01-01T00:00:00.000Z';
function fixture(): Workspace {
  const context = { briefRevisionId:'brief', sourceRevisionIds:['source-revision'] };
  return { schemaVersion:1, revision:5, brand:{ name:'', description:'', audience:'', tone:'', examples:'', avoid:'' },
    projects:[{ id:'project', name:'Project', archived:false, sourceIds:['source'], briefRevisionId:'brief', createdAt:now, updatedAt:now }],
    sources:[{ id:'source', revisionId:'source-revision' }], sourceRevisions:[], briefs:[],
    pieces:[{ id:'piece', projectId:'project', name:'Post', revisionId:'revision' }], pieceRevisions:[{ id:'revision', pieceId:'piece', body:{ channel:'linkedin', segments:['hello'] }, context, createdAt:now }],
    reviews:[{ id:'review', pieceId:'piece', revisionId:'revision', context, checks:{ accuracy:true, support:true, clarity:true, voice:true, takeaway:true, action:true, format:true }, questions:[], notes:'' }],
    approvals:[{ id:'approval', pieceId:'piece', revisionId:'revision', context, reviewId:'review', approvedBy:'Owner', createdAt:now }],
    publications:[], learnings:[], requests:[], proposals:[], messages:[], deliveries:[] };
}
describe('ready queue', () => {
  it('only includes an active, unpublished piece with exact current approval and review', () => {
    const workspace = fixture(); expect(readyPieces(workspace).map(item => item.id)).toEqual(['piece']);
    workspace.publications.push({ id:'pub', pieceId:'piece', revisionId:'revision', body:{ channel:'linkedin', segments:['hello'] }, publishedAt:'2026-01-01', reference:'', notes:'', recordedAt:now });
    expect(readyPieces(workspace)).toEqual([]);
    workspace.publications[0]!.revisionId = 'old'; expect(readyPieces(workspace)).toHaveLength(1);
    workspace.projects[0]!.archived = true; expect(readyPieces(workspace)).toEqual([]);
  });
  it('excludes a current revision with invalid format despite an older approval', () => {
    const workspace = fixture();
    workspace.pieceRevisions[0]!.body.segments = [' '.repeat(3)]; expect(readyPieces(workspace)).toEqual([]);
    workspace.pieceRevisions[0]!.body.segments = ['x'.repeat(3001)]; expect(readyPieces(workspace)).toEqual([]);
  });
  it('requires the exact reviewed source sequence after relinking', () => {
    const workspace = fixture(); workspace.projects[0]!.sourceIds.push('second'); workspace.sources.push({ id: 'second', revisionId: 'second-revision' });
    const context = { briefRevisionId: 'brief', sourceRevisionIds: ['source-revision', 'second-revision'] };
    workspace.reviews[0]!.context = context; workspace.approvals[0]!.context = context;
    expect(readyPieces(workspace)).toHaveLength(1);
    workspace.projects[0]!.sourceIds.reverse(); expect(readyPieces(workspace)).toEqual([]);
  });
  it('removes readiness for changed context, revision, or unresolved review', () => {
    const workspace = fixture(); workspace.sources[0]!.revisionId = 'new-source'; expect(readyPieces(workspace)).toEqual([]);
    workspace.sources[0]!.revisionId = 'source-revision'; workspace.pieces[0]!.revisionId = 'new-revision'; expect(readyPieces(workspace)).toEqual([]);
    workspace.pieces[0]!.revisionId = 'revision'; workspace.reviews[0]!.questions.push({ id:'question', text:'Check this', blocking:true, resolved:false }); expect(readyPieces(workspace)).toEqual([]);
    workspace.reviews[0]!.questions[0]!.blocking = false; expect(readyPieces(workspace)).toHaveLength(1);
    workspace.reviews[0]!.checks.accuracy = false; expect(readyPieces(workspace)).toEqual([]);
    workspace.reviews[0]!.checks.accuracy = true; workspace.reviews.push({ ...workspace.reviews[0]!, id:'new-review' }); expect(readyPieces(workspace)).toEqual([]);
  });
});
describe('reconciliation and drafts', () => {
  it('rejects older epochs and snapshots behind the latest revision', () => {
    expect(nextEpoch(4, 3)).toBe(4); expect(nextEpoch(4, 5)).toBe(5);
    expect(acceptsSnapshot(5, 4, 0, 99)).toBe(false);
    expect(acceptsSnapshot(5, 5, 8, 7)).toBe(false);
    expect(acceptsSnapshot(5, 5, 8, 8)).toBe(true);
  });
  it('retains newer typing when an earlier save is acknowledged', () => {
    const initial = { value:{ text:'first' }, dirty:true, saving:true };
    const updated = editDraft(initial, { text:'newer' });
    expect(acknowledgeDraft(updated, initial.value)).toEqual({ value:{ text:'newer' }, dirty:true, saving:false });
    expect(acknowledgeDraft(updated, updated.value)).toEqual({ value:{ text:'newer' }, dirty:false, saving:false });
  });
});
