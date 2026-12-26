import { describe, expect, it } from 'vitest';
import { available, resolveProject } from '../../../src/electron-renderer/features/content/project-navigation';
import type { Destination } from '../../../src/electron-renderer/features/content/project-navigation';
import type { Workspace } from '../../../src/shared/schemas/content';

const ready = { origin:'ready', target:{ section:'Delivery', focus:'publication', pieceId:'second', revisionId:'observed' } } as const;
const now = '2026-03-01T00:00:00Z';
function fixture(): Workspace {
  return {
    schemaVersion:1, revision:1, brand:{ name:'', description:'', audience:'', tone:'', examples:'', avoid:'' },
    projects:[{ id:'p', name:'Project', archived:false, sourceIds:[], briefRevisionId:'b', createdAt:now, updatedAt:now }],
    pieces:[
      { id:'first', projectId:'p', name:'Same name', revisionId:'other' },
      { id:'second', projectId:'p', name:'Same name', revisionId:'newHead' },
    ],
    pieceRevisions:[{ id:'observed', pieceId:'second', body:{channel:'linkedin', segments:['Saved wording']},
      context:{briefRevisionId:'b',sourceRevisionIds:[]}, createdAt:now }],
    sources:[], sourceRevisions:[], briefs:[], reviews:[], approvals:[], publications:[], learnings:[], requests:[], proposals:[], messages:[], deliveries:[],
  };
}
describe('workspace-scoped project navigation', () => {
  it('preserves resume and new project defaults without an explicit destination', () => {
    expect(resolveProject('p', false, undefined, null, undefined, 1)).toEqual({ section:'Brief', cursor:{projectId:'p',section:'Brief'}, intent:null });
    expect(resolveProject('p', false, 'Review', null, undefined, 2).section).toBe('Review');
    expect(resolveProject('p', false, 'Review', '2026-09-30', undefined, 3).section).toBe('Write');
  });
  it('explicit targets win over proposed dates and cursor persistence contains no transient details', () => {
    const calendar: Destination = { origin:'calendar', target:{section:'Delivery',focus:'calendar',pieceId:'second'} };
    const suggestion: Destination = { origin:'suggestion', target:{section:'Sources',focus:'source'} };
    for (const destination of [ready, calendar, suggestion]) {
      const result = resolveProject('p', false, 'Review', '2026-09-30', destination, 4);
      expect(result.section).toBe(destination.target.section);
      expect(result.cursor).toEqual({ projectId:'p', section:result.section });
      expect(result.intent).toEqual({ ...destination, projectId:'p', token:4 });
    }
  });
  it('retains return origin across repeated activations and drops it on ordinary navigation', () => {
    const initial = resolveProject('p', false, 'Review', null, ready, 4);
    const repeated = resolveProject('p', false, 'Delivery', null, ready, 5);
    expect(initial.intent?.token).toBe(4);
    expect(repeated.intent).toMatchObject({ token:5, origin:'ready', target:{pieceId:'second', revisionId:'observed'} });
    expect(resolveProject('p', false, repeated.section, null, undefined, 6).intent).toBeNull();
  });
  it('keeps the observed version for review after head changes, never substitutes another piece', () => {
    const workspace = fixture();
    const { intent } = resolveProject('p', false, undefined, null, ready, 1);
    expect(available(workspace, intent!)).toBe(true);
    workspace.pieceRevisions[0]!.pieceId = 'first';
    expect(available(workspace, intent!)).toBe(false);
    workspace.pieceRevisions[0]!.pieceId = 'second';
    workspace.pieces.pop();
    expect(available(workspace, intent!)).toBe(false);
  });
  it('routes unavailable, archived and cross-project destinations safely', () => {
    const workspace = fixture();
    const { intent } = resolveProject('p', false, undefined, null, ready, 1);
    workspace.pieces[1]!.projectId = 'elsewhere';
    expect(available(workspace, intent!)).toBe(false);
    workspace.pieces[1]!.projectId = 'p';
    workspace.projects[0]!.archived = true;
    expect(available(workspace, intent!)).toBe(false);
    const restore = resolveProject('p', true, 'Review', '2026-09-30', { origin:'suggestion', target:{ section:'Brief', focus:'restore' } }, 2);
    expect(restore.cursor).toBeNull();
    expect(available(workspace, restore.intent!)).toBe(true);
    workspace.projects = [];
    expect(available(workspace, restore.intent!)).toBe(false);
  });
  it('invalidates a specific history target on deletion', () => {
    const workspace = fixture();
    workspace.publications.push({ id:'pub', pieceId:'second', revisionId:'observed', body:{channel:'linkedin',segments:['Saved wording']},
      publishedAt:'2026-03-01', recordedAt:now, reference:'', notes:'' });
    const { intent } = resolveProject('p', false, 'Brief', null, { origin:'suggestion', target:{ section:'Delivery', focus:'history', pieceId:'second', publicationId:'pub' } }, 3);
    expect(available(workspace, intent!)).toBe(true);
    workspace.publications.pop();
    expect(available(workspace, intent!)).toBe(false);
  });
});
