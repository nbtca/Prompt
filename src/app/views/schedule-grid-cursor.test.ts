import { describe, it, expect } from 'vitest';
import type {
  Timetable,
  TimetableMeeting,
  TimetablePeriod,
  Weekday,
} from '@nbtca/nbtcal/timetable';
import { termSchedule } from '../../features/school-days.js';
import {
  todayGridCursor,
  handleGridKey,
  KEY_ARROW_DOWN,
  KEY_ARROW_LEFT,
  KEY_ARROW_RIGHT,
  KEY_ARROW_UP,
  KEY_ENTER_CR,
} from './schedule-grid-cursor.js';

const periods: TimetablePeriod[] = [
  { period: 1, label: null, start: '08:00', end: '08:45' },
  { period: 2, label: null, start: '08:55', end: '09:40' },
  { period: 3, label: null, start: '10:00', end: '10:45' },
];
function mk(o: Partial<TimetableMeeting>): TimetableMeeting {
  return {
    sourceId: null,
    courseName: 'Math',
    teacherNames: [],
    location: null,
    weekday: 1,
    startPeriod: 1,
    endPeriod: 1,
    weeks: [1],
    kind: 'regular',
    ...o,
  };
}

function timetableOf(...meetings: TimetableMeeting[]): Timetable {
  return {
    term: { academicYear: '2026', semester: '3' },
    meetings,
    unresolvedItems: [],
    periods,
    calendarDays: [],
    warnings: [],
    fetchedAt: new Date('2026-08-01T00:00:00Z'),
  };
}

const WEEK_ONE = '2026-09-07';

describe('todayGridCursor', () => {
  const at = (iso: string, ...meetings: TimetableMeeting[]) =>
    todayGridCursor(
      termSchedule(timetableOf(...meetings), WEEK_ONE),
      periods,
      new Date(`${iso}+08:00`),
    );
  const early = mk({ weekday: 1, startPeriod: 1, endPeriod: 1 });
  const late = mk({ weekday: 1, startPeriod: 3, endPeriod: 3 });
  const friday = mk({ weekday: 5, startPeriod: 2, endPeriod: 2 });

  it('starts on the class in progress, then on the next one', () => {
    expect(at('2026-09-07T08:44', early, late, friday)).toEqual({ weekday: 1, period: 1 });
    expect(at('2026-09-07T08:45', early, late, friday)).toEqual({ weekday: 1, period: 3 });
    expect(at('2026-09-07T20:00', early, late, friday)).toEqual({ weekday: 5, period: 2 });
  });
  it('stays on today once the classes of the week are over', () => {
    expect(at('2026-09-11T20:00', early, friday)).toEqual({ weekday: 5, period: 2 });
  });
  it('goes back to Monday on a weekend without classes', () => {
    expect(at('2026-09-12T10:00', late)).toEqual({ weekday: 1, period: 3 });
  });
  it('starts on the first class of the preview before the term', () => {
    expect(at('2026-09-04T10:00', friday)).toEqual({ weekday: 5, period: 2 });
  });
  it('uses the first period when the week has no classes', () => {
    expect(at('2026-09-09T10:00')).toEqual({ weekday: 3, period: 1 });
  });
});

describe('moving the cursor', () => {
  const tt = timetableOf(
    mk({ weekday: 1, startPeriod: 1, endPeriod: 2 }),
    mk({ weekday: 1, startPeriod: 3, endPeriod: 3 }),
    mk({ weekday: 4, startPeriod: 2, endPeriod: 2 }),
    mk({ weekday: 5, startPeriod: 1, endPeriod: 1, weeks: [2] }),
  );
  const press = (key: string, weekday: Weekday, period: number) =>
    handleGridKey(key, { weekday, period }, tt, 1, WEEK_ONE);
  const to = (weekday: Weekday, period: number) => ({
    kind: 'moveCursor',
    cursor: { weekday, period },
  });

  it('goes down and up from class to class, over free periods and days', () => {
    expect(press(KEY_ARROW_DOWN, 1, 2)).toEqual(to(1, 3));
    expect(press(KEY_ARROW_DOWN, 1, 3)).toEqual(to(4, 2));
    expect(press(KEY_ARROW_UP, 4, 2)).toEqual(to(1, 3));
    expect(press(KEY_ARROW_UP, 1, 3)).toEqual(to(1, 1));
  });
  it('stops at the first and the last class of the week', () => {
    expect(press(KEY_ARROW_UP, 1, 2)).toEqual(to(1, 2));
    expect(press(KEY_ARROW_DOWN, 4, 2)).toEqual(to(4, 2));
  });
  it('leaves a free day for the nearest class in that direction', () => {
    expect(press(KEY_ARROW_DOWN, 2, 1)).toEqual(to(4, 2));
    expect(press(KEY_ARROW_UP, 2, 1)).toEqual(to(1, 3));
  });
  it('lands on the closest class of the next day, and keeps the period on a free day', () => {
    expect(press(KEY_ARROW_RIGHT, 3, 3)).toEqual(to(4, 2));
    expect(press(KEY_ARROW_LEFT, 2, 2)).toEqual(to(1, 1));
    expect(press(KEY_ARROW_RIGHT, 1, 3)).toEqual(to(2, 3));
  });
  it('does not wrap past Monday or Sunday', () => {
    expect(press(KEY_ARROW_LEFT, 1, 3)).toEqual(to(1, 3));
    expect(press(KEY_ARROW_RIGHT, 7, 1)).toEqual(to(7, 1));
  });
});

describe('handleGridKey', () => {
  const tt: Timetable = {
    term: { academicYear: '2026', semester: '3' },
    meetings: [mk({ weekday: 1, startPeriod: 1, endPeriod: 2, weeks: [1] })],
    unresolvedItems: [],
    periods,
    calendarDays: [],
    warnings: [],
    fetchedAt: new Date('2026-08-01T00:00:00Z'),
  };

  it('moves the cursor on an arrow key', () => {
    const result = handleGridKey(KEY_ARROW_RIGHT, { weekday: 1, period: 1 }, tt, 1);
    expect(result).toEqual({ kind: 'moveCursor', cursor: { weekday: 2, period: 1 } });
  });

  it('opens detail on Enter when the cursor cell has a meeting, whether starting or continuing', () => {
    const starting = handleGridKey(KEY_ENTER_CR, { weekday: 1, period: 1 }, tt, 1);
    expect(starting.kind).toBe('openDetail');
    const continuing = handleGridKey(KEY_ENTER_CR, { weekday: 1, period: 2 }, tt, 1);
    expect(continuing.kind).toBe('openDetail');
  });

  it('is a no-op on Enter when the cursor cell is empty', () => {
    expect(handleGridKey(KEY_ENTER_CR, { weekday: 2, period: 1 }, tt, 1)).toEqual({
      kind: 'emptyCell',
    });
  });

  it('is a no-op for any other key', () => {
    expect(handleGridKey('x', { weekday: 1, period: 1 }, tt, 1)).toEqual({ kind: 'none' });
  });
});
