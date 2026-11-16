import { randomUUID } from 'node:crypto';
import { calendarDate } from '../../../shared/schemas/content';
import type { Calendar, CalendarChange, CalendarPlan, CalendarScope, PlanDetails, Workspace } from '../../../shared/schemas/content';
import { approved } from './editorial';
import { addDays, localDate, localDateTime, moveTimedInZone, validDetails, validZone } from './calendar-time';

export function ensureCalendar(w: Workspace): Calendar {
  return w.calendar ??= { displayTimeZone: 'UTC', plans: [], conversations: [] };
}
export function latest(w: Workspace, pieceId: string): { plan: CalendarPlan; version: CalendarPlan['versions'][number] } | undefined {
  const plan = [...(w.calendar?.plans ?? [])].reverse().find(item => item.pieceId === pieceId);
  return plan ? { plan, version: plan.versions[plan.versions.length - 1]! } : undefined;
}
export function requirePiece(w: Workspace, pieceId: string, scope?: CalendarScope): void {
  const piece = w.pieces.find(item => item.id === pieceId);
  if (!piece || !w.projects.some(item => item.id === piece.projectId && !item.archived) || (scope && !scope.projectIds.includes(piece.projectId))) throw new Error('INVALID_INPUT');
}
export function checkScope(w: Workspace, scope: CalendarScope): void {
  if (!validZone(scope.timeZone) || scope.from > scope.to || new Set(scope.projectIds).size !== scope.projectIds.length || scope.projectIds.some(id => !w.projects.some(p => p.id === id && !p.archived))) throw new Error('INVALID_INPUT');
}
export function save(w: Workspace, pieceId: string, expected: string | null, details: PlanDetails, at: string): string {
  requirePiece(w, pieceId);
  if (!validDetails(details)) throw new Error('INVALID_INPUT');
  const previous = latest(w, pieceId);
  if ((previous?.version.id ?? null) !== expected) throw new Error('CONFLICT');
  const calendar = ensureCalendar(w);
  const plan = previous?.version.outcome.kind === 'active' ? previous.plan : { id: randomUUID(), pieceId, versions: [] };
  if (plan !== previous?.plan) calendar.plans.push(plan);
  const id = randomUUID();
  plan.versions.push({ id, details: structuredClone(details), outcome: { kind: 'active' }, createdAt: at });
  return id;
}
export function validCalendar(w: Workspace): boolean {
  const c = w.calendar;
  if (!c) return true;
  if (!validZone(c.displayTimeZone) || new Set(c.plans.map(p => p.id)).size !== c.plans.length || new Set(c.conversations.map(x => x.id)).size !== c.conversations.length) return false;
  const versionIds = new Set<string>(), active = new Set<string>(), fulfilled = new Set<string>();
  for (const p of c.plans) {
    if (!w.pieces.some(x => x.id === p.pieceId) || active.has(p.pieceId) || p.versions[0]?.outcome.kind !== 'active') return false;
    for (let i = 0; i < p.versions.length; i++) {
      const v = p.versions[i]!;
      if (versionIds.has(v.id) || !validDetails(v.details) || (i < p.versions.length - 1 && v.outcome.kind !== 'active')) return false;
      versionIds.add(v.id);
      if (i && v.outcome.kind !== 'active' && JSON.stringify(v.details) !== JSON.stringify(p.versions[i - 1]!.details)) return false;
      if (v.outcome.kind === 'fulfilled') {
        const publicationId = v.outcome.publicationId;
        if (fulfilled.has(publicationId) || !w.publications.some(pub => pub.id === publicationId && pub.pieceId === p.pieceId)) return false;
        fulfilled.add(v.outcome.publicationId);
      }
    }
    const last = p.versions[p.versions.length - 1]!;
    if (last.outcome.kind === 'active') { if (active.has(p.pieceId)) return false; active.add(p.pieceId); }
  }
  for (const conversation of c.conversations) {
    if (!validZone(conversation.scope.timeZone) || conversation.scope.from > conversation.scope.to || new Set(conversation.scope.projectIds).size !== conversation.scope.projectIds.length || conversation.scope.projectIds.some(id => !w.projects.some(p => p.id === id))) return false;
    if (new Set(conversation.changes.map(x => x.pieceId)).size !== conversation.changes.length || conversation.changes.some(x => !w.pieces.some(p => p.id === x.pieceId && conversation.scope.projectIds.includes(p.projectId)) || !validDetails(x.next) || (x.previous !== null && !validDetails(x.previous)) || (x.expectedPlanVersionId !== null && !c.plans.some(plan => plan.pieceId === x.pieceId && plan.versions.some(version => version.id === x.expectedPlanVersionId))))) return false;
    for (const change of conversation.changes) {
      const version = c.plans.find(plan => plan.pieceId === change.pieceId && plan.versions.some(item => item.id === change.expectedPlanVersionId))?.versions.find(item => item.id === change.expectedPlanVersionId);
      if (change.expectedPlanVersionId === null ? change.previous !== null : !version || JSON.stringify(change.previous) !== JSON.stringify(version.outcome.kind === 'active' ? version.details : null)) return false;
    }
    if (conversation.status === 'answer' ? conversation.changes.length !== 0 : conversation.changes.length === 0) return false;
    if (conversation.status === 'applied' ? !conversation.appliedChanges || conversation.appliedChanges.length !== conversation.changes.length || new Set(conversation.appliedChanges.map(x => x.pieceId)).size !== conversation.changes.length || conversation.appliedChanges.some(x => !conversation.changes.some(y => y.pieceId === x.pieceId) || !validDetails(x.next)) : conversation.appliedChanges !== undefined) return false;
  }
  return true;
}
function scopeDate(details: PlanDetails, zone: string): string {
  return details.kind === 'date' ? details.date : localDate(new Date(details.instant), zone);
}
function describeDetails(details: PlanDetails | null, zone: string): string {
  if (!details) return 'unscheduled';
  if (details.kind === 'date') return `${details.date} (date only)`;
  const displayed = localDateTime(new Date(details.instant), zone);
  return `${displayed.date} ${displayed.time} ${zone} (${details.date} ${details.time} ${details.timeZone})`;
}
export function answer(w: Workspace, scope: CalendarScope, ids: string[], prompt: string, at: string): { answer: string; changes: CalendarChange[] } {
  checkScope(w, scope);
  if (new Set(ids).size !== ids.length) throw new Error('INVALID_INPUT');
  ids.forEach(id => {
    requirePiece(w, id, scope);
    const item = latest(w, id);
    if (item?.version.outcome.kind === 'active' && (scopeDate(item.version.details, scope.timeZone) < scope.from || scopeDate(item.version.details, scope.timeZone) > scope.to)) throw new Error('INVALID_INPUT');
  });
  const text = prompt.toLowerCase();
  const pieces = w.pieces.filter(p => scope.projectIds.includes(p.projectId) && !w.projects.find(x => x.id === p.projectId)?.archived && (!ids.length || ids.includes(p.id)));
  const today = localDate(new Date(at), scope.timeZone);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const nextMonday = addDays(today, ((8 - weekday) % 7) || 7);
  const explicit = text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  let destination: string | undefined = explicit;
  if (/next tuesday/.test(text)) destination = addDays(today, ((9 - weekday) % 7) || 7);
  if (/following week/.test(text)) destination = addDays(nextMonday, 7);
  else if (/next week|across the week/.test(text)) destination = nextMonday;
  const isMove = /\b(move|reschedule|schedule|plan|spread)\b/.test(text) && !!destination && ids.length > 0;
  if (isMove && destination) {
    if (!calendarDate.safeParse(destination).success) throw new Error('INVALID_INPUT');
    const changes: CalendarChange[] = [];
    for (const [index, piece] of pieces.entries()) {
      const old = latest(w, piece.id);
      const previous = old?.version.outcome.kind === 'active' ? old.version.details : null;
      const date = addDays(destination, /spread|across the week/.test(text) ? index % 7 : 0);
      const next = previous?.kind === 'timed' ? moveTimedInZone(previous, date, scope.timeZone) : { kind: 'date' as const, date, preparationDate: previous?.preparationDate ?? null };
      if (!next) return { answer: 'A proposed local time is unavailable or ambiguous on the new date. Choose a valid time and interpretation in the plan editor.', changes: [] };
      if (!validDetails(next)) return { answer: 'The proposed date conflicts with a preparation deadline. Edit the deadline before moving these pieces.', changes: [] };
      changes.push({ pieceId: piece.id, expectedPlanVersionId: old?.version.id ?? null, previous: previous && structuredClone(previous), next });
    }
    return { answer: `Review the proposed dates in ${scope.timeZone} before applying them.\n${changes.map(change => { const piece = pieces.find(item => item.id === change.pieceId)!; return `${piece.name}: ${describeDetails(change.previous, scope.timeZone)} → ${describeDetails(change.next, scope.timeZone)}`; }).join('\n')}`, changes };
  }
  const recognized = /planned|review|unscheduled|approved|what|which|show/.test(text);
  if (!recognized) return { answer: 'Ask what is planned, which planned pieces need review, or which approved pieces are unscheduled. Select pieces to propose a move to a date, next Tuesday, next week, or the following week.', changes: [] };
  const rangeFrom = /next week/.test(text) && nextMonday > scope.from ? nextMonday : scope.from;
  const weekEnd = addDays(nextMonday, 6);
  const rangeTo = /next week/.test(text) && weekEnd < scope.to ? weekEnd : scope.to;
  const matches = pieces.filter(p => {
    const plan = latest(w, p.id); const active = plan?.version.outcome.kind === 'active';
    if (/unscheduled/.test(text)) { if (active) return false; } else if (!active || scopeDate(plan.version.details, scope.timeZone) < rangeFrom || scopeDate(plan.version.details, scope.timeZone) > rangeTo) return false;
    if (/approved/.test(text) && !approved(w, p.id)) return false;
    if (/review/.test(text) && approved(w, p.id)) return false;
    return true;
  });
  return { answer: matches.length ? matches.map(p => `${p.name} (${w.projects.find(x => x.id === p.projectId)?.name})${latest(w, p.id)?.version.outcome.kind === 'active' ? `: ${describeDetails(latest(w, p.id)!.version.details, scope.timeZone)}` : ': unscheduled'}; ${approved(w, p.id) ? 'approved' : 'needs review'}`).join('\n') : 'No matching pieces in the selected scope and date range.', changes: [] };
}
