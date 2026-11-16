import type { Workspace, CalendarPlan, PlanDetails } from '../../../shared/schemas/content';
import { currentApproval } from './model';
import { localParts, validZone } from './calendar-time';
export type Piece = Workspace['pieces'][number];
export function latestPlan(workspace: Workspace, pieceId: string): { plan: CalendarPlan; version: CalendarPlan['versions'][number] } | null {
  const plan = [...(workspace.calendar?.plans ?? [])].reverse().find(item => item.pieceId === pieceId);
  return plan ? { plan, version: plan.versions[plan.versions.length - 1]! } : null;
}
export function activePlan(workspace: Workspace, pieceId: string) {
  const latest = latestPlan(workspace, pieceId); return latest?.version.outcome.kind === 'active' ? latest : null;
}
export function displayDate(details: PlanDetails, zone: string): string {
  return details.kind === 'date' || !validZone(zone) ? details.date : localParts(details.instant, zone).date;
}
export function readiness(workspace: Workspace, piece: Piece): string {
  if (currentApproval(workspace, piece)) return 'Approved';
  const body = workspace.pieceRevisions.find(item => item.id === piece.revisionId)?.body;
  return body?.segments.every(segment => segment.trim()) ? 'Needs review' : 'Drafting';
}
