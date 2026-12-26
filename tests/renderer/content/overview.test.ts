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

describe('project actions and destinations', () => {
 it.each([
  ['archived', 'Brief', 'restore'], ['no sources', 'Sources', 'source'],
  ['angle', 'Brief', 'angle'], ['takeaway', 'Brief', 'takeaway'],
  ['no piece', 'Write', 'add'], ['draft', 'Write', 'draft'],
  ['changed', 'Review', 'evidence'], ['review', 'Review', 'review'],
 ] as const)('selects the exact step for %s', (condition, section, focus) => {
   const workspace = fixture(); const project = workspace.projects[0]!;
   switch (condition) {
    case 'archived': project.archived = true; project.sourceIds = []; break;
    case 'no sources': project.sourceIds = []; break;
    case 'angle': workspace.briefs[0]!.value.angle = '  '; break;
    case 'takeaway': workspace.briefs[0]!.value.takeaway = ''; break;
    case 'no piece': workspace.pieces = []; break;
    case 'draft': workspace.pieceRevisions[0]!.body.segments = ['']; break;
    case 'changed': workspace.sources[0]!.revisionId = 'v2'; break;
   }
   expect(projectNextAction(workspace, project).target).toMatchObject({ section, focus });
 });
 it('chooses the first matching piece within each priority, including a non-first blocker', () => {
   const workspace = fixture(); const project = workspace.projects[0]!;
   const context = workspace.pieceRevisions[0]!.context;
   workspace.pieceRevisions[0]!.body.segments = [' '];
   for (const id of ['second', 'third']) {
     workspace.pieces.push({ ...workspace.pieces[0]!, id, revisionId:id });
     workspace.pieceRevisions.push({ ...workspace.pieceRevisions[0]!, id, pieceId:id, body:{channel:'linkedin',segments:['Written']} });
     workspace.reviews.push({ id, pieceId:id, revisionId:id, context, checks:{ accuracy:true, support:true, clarity:true, voice:true, takeaway:true, action:true, format:true }, questions:[{ id, text:'Check', blocking:true, resolved:false }], notes:'' });
   }
   expect(projectNextAction(workspace, project).target).toMatchObject({ focus:'blocker', pieceId:'second' });
   workspace.reviews[1]!.questions = [];
   workspace.approvals.push({ id:'approved', pieceId:'third', revisionId:'third', context, reviewId:'third', approvedBy:'Owner', createdAt:now });
   expect(projectNextAction(workspace, project).target).toEqual({ section:'Delivery', focus:'publication', pieceId:'third', revisionId:'third' });
   workspace.pieces.pop();
   workspace.reviews[0]!.questions = [];
   expect(projectNextAction(workspace, project).target).toMatchObject({ focus:'draft', pieceId:'piece' });
 });
 it('opens the exact publication missing a learning, then the first existing lesson', () => {
   const workspace = fixture(); const project = workspace.projects[0]!;
   for (const id of ['first', 'second']) {
     workspace.publications.push({ id, pieceId:'piece', revisionId:'revision', body:{ channel:'linkedin', segments:['A draft'] }, publishedAt:'2026-01-01', reference:'', notes:'', recordedAt:now });
   }
   const learning = { publicationId:'first', audienceQuestions:'', observations:'', results:'', interpretation:'', lesson:'Learned', nextExperiment:'' };
   workspace.learnings.push(learning);
   expect(projectNextAction(workspace, project).target).toMatchObject({ focus:'history', publicationId:'second' });
   workspace.learnings.push({ ...learning, publicationId:'second' });
   expect(projectNextAction(workspace, project)).toMatchObject({ action:'Review your learning', target:{ focus:'history', publicationId:'first' } });
 });
});
