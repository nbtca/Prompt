import { describe, it, expect } from 'vitest';
import type { CalendarEvent } from '@nbtca/nbtcal';
import { chineseNumber, schoolDays } from './school-days.js';
import { parseLocalDate } from '../core/calendar-day.js';

const allDay = (title: string, start: string, end: string | null): CalendarEvent => ({
  uid: title,
  title,
  start: parseLocalDate(start),
  end: end ? parseLocalDate(end) : null,
  isAllDay: true,
  location: null,
  description: null,
  recurring: false,
});

const calendar = (events: CalendarEvent[]) => ({ inRange: () => events });

describe('chineseNumber', () => {
  it('reads digits and Chinese numerals up to the nineties', () => {
    expect(chineseNumber('7')).toBe(7);
    expect(chineseNumber('七')).toBe(7);
    expect(chineseNumber('十')).toBe(10);
    expect(chineseNumber('十六')).toBe(16);
    expect(chineseNumber('二十')).toBe(20);
    expect(chineseNumber('二十三')).toBe(23);
    expect(chineseNumber('百')).toBeUndefined();
  });
});

describe('schoolDays', () => {
  it('expands days off with an exclusive end and reads make-up days', () => {
    const days = schoolDays(
      calendar([
        allDay('国庆节放假', '2026-10-01', '2026-10-08'),
        allDay('中秋节放假', '2026-09-25', null),
        allDay('上第七周(周五)的课', '2026-10-10', '2026-10-11'),
        allDay('上第十六周（周五）的课', '2027-01-12', '2027-01-13'),
        allDay('校运动会', '2026-10-29', '2026-10-31'),
      ]),
      new Date(0),
      new Date(0),
    );
    expect([...days.off.keys()]).toEqual([
      '2026-10-01',
      '2026-10-02',
      '2026-10-03',
      '2026-10-04',
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
      '2026-09-25',
    ]);
    expect(days.off.get('2026-10-01')).toBe('国庆节放假');
    expect(days.swaps.get('2026-10-10')).toEqual({ week: 7, weekday: 5 });
    expect(days.swaps.get('2027-01-12')).toEqual({ week: 16, weekday: 5 });
  });

  it('ignores timed events even when their title looks like a day off', () => {
    const timed = { ...allDay('元旦放假', '2027-01-01', '2027-01-02'), isAllDay: false };
    expect(schoolDays(calendar([timed]), new Date(0), new Date(0)).off.size).toBe(0);
  });
});
