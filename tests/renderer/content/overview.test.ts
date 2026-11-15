import { describe, expect, it } from 'vitest';
import type { Workspace } from '../../../src/shared/schemas/content';
import { projectNextAction } from '../../../src/electron-renderer/features/content/overview';
const now = '2026-01-01T00:00:00.000Z';
function fixture(): Workspace {
 const context = { briefRevisionId:'brief', sourceRevisionIds:['source-revision'] };
 return { schemaVersion:1, revision:1, brand:{ name:'', description:'', audience:'', tone:'', examples:'', avoid:'' }, projects:[{ id:'project', name:'Project', archived:false, sourceIds:['source'], briefRevisionId:'brief', createdAt:now, updatedAt:now }], sources:[{ id:'source', revisionId:'source-revision' }], sourceRevisions:[], briefs:[{ id:'brief', projectId:'project', sourceRevisionIds:['source-revision'], createdAt:now, value:{ audience:'Leaders', purpose:'', takeaway:'A takeaway', angle:'An angle', tone:'', supportingMaterial:'', desiredAction:'', excerpt:'', interpretation:'', payoff:'' } }], pieces:[{ id:'piece', projectId:'project', name:'Post', revisionId:'revision' }], pieceRevisions:[{ id:'revision', pieceId:'piece', body:{ channel:'linkedin', segments:['A draft'] }, context, createdAt:now }], reviews:[], approvals:[], publications:[], learnings:[], requests:[], proposals:[], messages:[], deliveries:[] };
}
describe('project overview', () => {
 it('guides new work through material, direction and writing', () => {
  const workspace = fixture(); const project = workspace.projects[0]!;
  project.sourceIds = []; expect(projectNextAction(workspace, project).action).toBe('Add source material');
  project.sourceIds = ['source']; workspace.briefs[0]!.value.angle = ''; expect(projectNextAction(workspace, project).action).toContain('Choose an angle');
  workspace.briefs[0]!.value.angle = 'Angle'; workspace.pieceRevisions[0]!.body.segments = ['']; expect(projectNextAction(workspace, project).action).toBe('Finish a draft');
 });
 it('surfaces blocking questions and changed source context', () => {
  const workspace = fixture(); const project = workspace.projects[0]!; const context = workspace.pieceRevisions[0]!.context;
  workspace.reviews.push({ id:'review', pieceId:'piece', revisionId:'revision', context, checks:{ accuracy:true, support:true, clarity:true, voice:true, takeaway:true, action:true, format:true }, questions:[{ id:'question', text:'Check claim', blocking:true, resolved:false }], notes:'' });
  expect(projectNextAction(workspace, project).action).toBe('Resolve a blocking question');
  workspace.reviews[0]!.questions[0]!.resolved = true; workspace.sources[0]!.revisionId = 'new-source'; expect(projectNextAction(workspace, project).action).toBe('Review changed material');
 });
 it('points to approved delivery and learning after publication', () => {
  const workspace = fixture(); const project = workspace.projects[0]!; const context = workspace.pieceRevisions[0]!.context;
  workspace.reviews.push({ id:'review', pieceId:'piece', revisionId:'revision', context, checks:{ accuracy:true, support:true, clarity:true, voice:true, takeaway:true, action:true, format:true }, questions:[], notes:'' });
  workspace.approvals.push({ id:'approval', pieceId:'piece', revisionId:'revision', context, reviewId:'review', approvedBy:'Owner', createdAt:now });
  expect(projectNextAction(workspace, project).action).toContain('Copy or export');
  workspace.publications.push({ id:'publication', pieceId:'piece', revisionId:'revision', body:{ channel:'linkedin', segments:['A draft'] }, publishedAt:'2026-01-01', reference:'', notes:'', recordedAt:now });
  expect(projectNextAction(workspace, project).action).toContain('observations');
 });
});
