import { describe, expect, it } from 'vitest';
import { campusDateTime, type Timetable, type TimetableMeeting } from '@nbtca/nbtcal/timetable';
import { campusClock, todayAgenda } from './today.js';

const meeting = (o: Partial<TimetableMeeting>): TimetableMeeting => ({
  sourceId: null,
  courseName: 'Calculus',
  teacherNames: [],
  location: '3-201',
  weekday: 1,
  startPeriod: 1,
  endPeriod: 1,
  weeks: [1],
  kind: 'regular',
  ...o,
});

const timetable: Timetable = {
  term: { academicYear: '2026', semester: '3' },
  meetings: [
    meeting({ courseName: 'Calculus', startPeriod: 1, endPeriod: 1 }),
    meeting({ courseName: 'Physics', startPeriod: 2, endPeriod: 2, location: null }),
    meeting({ courseName: 'Tuesday only', weekday: 2 }),
  ],
  unresolvedItems: [],
  periods: [
    { period: 1, label: null, start: '08:00', end: '08:45' },
    { period: 2, label: null, start: '10:00', end: '10:45' },
  ],
  calendarDays: [],
  warnings: [],
  fetchedAt: new Date('2026-08-01T00:00:00Z'),
};

const schedule = { timetable, weekOneMonday: '2026-09-07' } as Parameters<typeof todayAgenda>[0];

function calendarOf(
  events: { title: string; start: Date; end?: Date; allDay?: boolean; location?: string }[],
) {
  return {
    inRange: (from: Date, to: Date) =>
      events
        .filter((e) => e.start < to && (e.end ?? e.start) >= from)
        .map((e) => ({
          uid: e.title,
          title: e.title,
          start: e.start,
          end: e.end,
          isAllDay: e.allDay ?? false,
          location: e.location,
          recurring: false,
        })),
  } as unknown as Parameters<typeof todayAgenda>[1];
}

describe('todayAgenda', () => {
  it('lists what is left of today, classes and events together, in time order', () => {
    const now = campusDateTime('2026-09-07', '08:30');
    const calendar = calendarOf([
      {
        title: '学习会',
        start: campusDateTime('2026-09-07', '20:30'),
        end: campusDateTime('2026-09-07', '21:30'),
        location: 'SB111',
      },
      {
        title: 'Yesterday',
        start: campusDateTime('2026-09-06', '20:30'),
        end: campusDateTime('2026-09-06', '21:30'),
      },
      { title: '维修日', start: campusDateTime('2026-09-07', '00:00'), allDay: true },
    ]);
    const items = todayAgenda(schedule, calendar, now);
    expect(items.map((item) => item.title)).toEqual(['维修日', 'Calculus', 'Physics', '学习会']);
    expect(items[1]?.location).toBe('3-201');
    expect(items[2]?.location).toBeNull();
  });

  it('drops classes and events that have already ended', () => {
    const now = campusDateTime('2026-09-07', '09:00');
    const items = todayAgenda(schedule, calendarOf([]), now);
    expect(items.map((item) => item.title)).toEqual(['Physics']);
  });

  it('still lists events without a saved timetable, and nothing with neither', () => {
    const now = campusDateTime('2026-09-07', '08:30');
    const calendar = calendarOf([
      {
        title: '学习会',
        start: campusDateTime('2026-09-07', '20:30'),
        end: campusDateTime('2026-09-07', '21:30'),
      },
    ]);
    expect(todayAgenda(null, calendar, now).map((item) => item.kind)).toEqual(['event']);
    expect(todayAgenda(null, undefined, now)).toEqual([]);
  });

  it('takes events from the campus day even when the machine is elsewhere', () => {
    const now = new Date('2026-09-07T00:30:00Z');
    const calendar = calendarOf([
      {
        title: 'Campus Monday evening',
        start: campusDateTime('2026-09-07', '20:30'),
        end: campusDateTime('2026-09-07', '21:30'),
      },
      {
        title: 'Campus Sunday evening',
        start: campusDateTime('2026-09-06', '20:30'),
        end: campusDateTime('2026-09-06', '21:30'),
      },
    ]);
    expect(todayAgenda(null, calendar, now).map((item) => item.title)).toEqual([
      'Campus Monday evening',
    ]);
  });
});

describe('campusClock', () => {
  it('prints campus time regardless of the machine time zone', () => {
    expect(campusClock(campusDateTime('2026-09-07', '08:05'))).toBe('08:05');
  });
});
