import { describe, it, expect } from 'vitest';
import type { CalendarEvent } from '@nbtca/nbtcal';
import { termSchoolDays } from './school-days.js';
import { parseLocalDate } from '../core/calendar-day.js';

const allDay = (title: string, start: string, end: string): CalendarEvent => ({
  uid: title,
  title,
  start: parseLocalDate(start),
  end: parseLocalDate(end),
  isAllDay: true,
  location: null,
  description: null,
  recurring: false,
});

describe('termSchoolDays', () => {
  it('reads the term window of the school calendar', () => {
    let window: [Date, Date] | undefined;
    const days = termSchoolDays(
      {
        inRange: (from, to) => {
          window = [from, to];
          return [
            allDay('国庆节放假', '2026-10-01', '2026-10-03'),
            allDay('上第七周(周五)的课', '2026-10-10', '2026-10-11'),
          ];
        },
      },
      '2026-09-14',
    );
    expect(window?.[0]).toEqual(parseLocalDate('2026-09-14'));
    expect(days.daysOff?.map((d) => d.date)).toEqual(['2026-10-01', '2026-10-02']);
    expect(days.makeUpDays).toEqual([
      { date: '2026-10-10', week: 7, weekday: 5, reason: '上第七周(周五)的课' },
    ]);
  });
});
