import type { PlanDetails } from '../../../shared/schemas/content';
export function validZone(zone: string): boolean {
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
}
export function localParts(instant: string, zone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instant));
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}
export function possibleInstants(date: string, time: string, zone: string): string[] {
  if (!validZone(zone) || !/^\d{4}-\d\d-\d\d$/.test(date) || !/^\d\d:\d\d$/.test(time)) return [];
  const base = Date.parse(`${date}T${time}:00Z`); if (!Number.isFinite(base)) return [];
  const results: string[] = [];
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (let offset = -14 * 60; offset <= 14 * 60; offset++) {
    const instant = new Date(base + offset * 60000).toISOString();
    const parts = formatter.formatToParts(new Date(instant));
    const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
    if (`${get('year')}-${get('month')}-${get('day')}` === date && `${get('hour')}:${get('minute')}` === time) results.push(instant);
  }
  return results;
}
export function addDays(date: string, count: number): string {
  const value = new Date(`${date}T12:00:00Z`); value.setUTCDate(value.getUTCDate() + count); return value.toISOString().slice(0, 10);
}
export function today(zone: string): string { return localParts(new Date().toISOString(), validZone(zone) ? zone : 'UTC').date; }
export function describePlanTime(details: PlanDetails | null, displayZone: string): string {
  if (!details) return 'Unscheduled';
  if (details.kind === 'date') return `${details.date} · Date only`;
  const publication = `${details.date} ${details.time} ${details.timeZone}`;
  if (!details.instant || !Number.isFinite(Date.parse(details.instant))) return `${publication} · Choose a valid instant`;
  const display = localParts(details.instant, displayZone);
  return `${publication} · Calendar: ${display.date} ${display.time} ${displayZone}`;
}
