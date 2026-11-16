import { calendarDate } from '../../../shared/schemas/content';
import type { PlanDetails } from '../../../shared/schemas/content';

export function validZone(zone: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }).format(); return true; } catch { return false; }
}
export function localDate(instant: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key)?.value).join('-');
}
export function localDateTime(instant: Date, zone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(instant);
  const get = (key: string) => parts.find(part => part.type === key)?.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}
export function validDetails(details: PlanDetails): boolean {
  const { preparationDate } = details;
  const publish = details;
  if (!calendarDate.safeParse(publish.date).success || (preparationDate && (!calendarDate.safeParse(preparationDate).success || preparationDate > publish.date))) return false;
  if (publish.kind === 'date') return true;
  if (!validZone(publish.timeZone)) return false;
  const instant = new Date(publish.instant);
  if (!Number.isFinite(instant.getTime()) || instant.getUTCSeconds() !== 0 || instant.getUTCMilliseconds() !== 0) return false;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: publish.timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(instant);
  const get = (key: string) => parts.find(part => part.type === key)?.value;
  return `${get('year')}-${get('month')}-${get('day')}` === publish.date && `${get('hour')}:${get('minute')}` === publish.time;
}
export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`); value.setUTCDate(value.getUTCDate() + days); return value.toISOString().slice(0, 10);
}
export function moveTimed(details: Extract<PlanDetails, { kind: 'timed' }>, date: string): PlanDetails | undefined {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = details.time.split(':').map(Number);
  const wall = Date.UTC(year!, month! - 1, day!, hour!, minute!);
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: details.timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const candidates = new Set<string>();
  for (let offset = -36; offset <= 36; offset += 6) {
    const sample = wall + offset * 3600000;
    const parts = formatter.formatToParts(new Date(sample));
    const get = (key: string) => Number(parts.find(part => part.type === key)?.value);
    const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
    const instant = new Date(wall - (local - sample)).toISOString();
    const moved: PlanDetails = { ...details, date, instant };
    if (validDetails(moved)) candidates.add(instant);
  }
  return candidates.size === 1 ? { ...details, date, instant: [...candidates][0]! } : undefined;
}

export function moveTimedInZone(details: Extract<PlanDetails, { kind: 'timed' }>, date: string, zone: string): PlanDetails | undefined {
  const displayed = localDateTime(new Date(details.instant), zone);
  const moved = moveTimed({ ...details, ...displayed, timeZone: zone, preparationDate: null }, date);
  if (!moved || moved.kind !== 'timed') return undefined;
  const original = localDateTime(new Date(moved.instant), details.timeZone);
  return { ...details, ...original, instant: moved.instant };
}
