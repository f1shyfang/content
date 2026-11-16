import { describe, expect, it } from 'vitest';
import { describePlanTime, localParts, possibleInstants } from '../../../src/electron-renderer/features/content/calendar-time';
describe('calendar time', () => {
  it('rejects a missing local time and presents both instants for a repeated time', () => {
    expect(possibleInstants('2026-03-08', '02:30', 'America/New_York')).toEqual([]);
    expect(possibleInstants('2026-11-01', '01:30', 'America/New_York')).toEqual(['2026-11-01T05:30:00.000Z', '2026-11-01T06:30:00.000Z']);
  });
  it('shows both publication and calendar dates when a timed plan crosses midnight', () => {
    expect(describePlanTime({ kind: 'timed', date: '2026-11-01', time: '01:30', timeZone: 'America/New_York', instant: '2026-11-01T05:30:00.000Z', preparationDate: null }, 'America/Los_Angeles')).toBe('2026-11-01 01:30 America/New_York · Calendar: 2026-10-31 22:30 America/Los_Angeles');
    expect(describePlanTime({ kind: 'date', date: '2026-11-01', preparationDate: null }, 'UTC')).toBe('2026-11-01 · Date only');
  });
  it('renders the same instant in another time zone', () => {
    expect(localParts('2026-11-01T05:30:00.000Z', 'UTC')).toEqual({ date: '2026-11-01', time: '05:30' });
  });
});
