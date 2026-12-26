import type { Workspace } from '../../../shared/schemas/content';
import type { Cursor } from './resume';

type Publication = { section:'Delivery'; focus:'publication'; pieceId:string; revisionId:string };
export type SuggestionTarget =
  | { section:'Brief'; focus:'restore' | 'angle' | 'takeaway' }
  | { section:'Sources'; focus:'source' }
  | { section:'Write'; focus:'add' }
  | { section:'Write'; focus:'draft'; pieceId:string; revisionId:string }
  | { section:'Review'; focus:'blocker' | 'evidence' | 'review'; pieceId:string; revisionId:string }
  | Publication
  | { section:'Delivery'; focus:'history'; pieceId:string; publicationId:string };

export type Destination =
  | { origin:'suggestion'; target:SuggestionTarget }
  | { origin:'ready'; target:Publication }
  | { origin:'calendar'; target:{ section:'Write' | 'Delivery'; focus:'calendar'; pieceId:string } };

export type Intent = Destination & { projectId:string; token:number };

export function resolveProject(
  projectId:string, archived:boolean, previous:Cursor['section'] | undefined, proposedDate:string | null,
  destination:Destination | undefined, token:number,
) {
  const section = destination?.target.section ?? (proposedDate ? 'Write' : previous ?? 'Brief');
  const intent:Intent | null = destination ? { ...destination, projectId, token } : null;
  return { section, intent, cursor:archived ? null : { projectId, section } };
}

// Stale approval or head stays inspectable. Only unavailable identities invalidate the destination.
export function available(workspace: Workspace, intent: Intent) {
  const project = workspace.projects.find(item => item.id === intent.projectId);
  const target = intent.target;
  if (!project || project.archived !== (target.focus === 'restore')) return false;
  if (!('pieceId' in target)) return true;
  if (!workspace.pieces.some(item => item.id === target.pieceId && item.projectId === project.id)) return false;
  if (target.focus === 'history') return workspace.publications.some(item => item.id === target.publicationId && item.pieceId === target.pieceId);
  if (target.focus === 'publication') return workspace.pieceRevisions.some(item => item.id === target.revisionId && item.pieceId === target.pieceId);
  return true;
}
