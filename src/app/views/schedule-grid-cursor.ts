import {
  campusDateTime,
  campusIsoDate,
  type Timetable,
  type TimetableMeeting,
  type TimetablePeriod,
  type TimetableSchedule,
  type Weekday,
} from '@nbtca/nbtcal/timetable';
import { termSchedule } from '../../features/school-days.js';

export interface GridCursor {
  weekday: Weekday;
  period: number;
}

export const KEY_ARROW_LEFT = '\x1b[D';
export const KEY_ARROW_RIGHT = '\x1b[C';
export const KEY_ARROW_UP = '\x1b[A';
export const KEY_ARROW_DOWN = '\x1b[B';
export const KEY_ENTER_CR = '\r';
export const KEY_ENTER_LF = '\n';

function classesOnDay(
  schedule: TimetableSchedule,
  week: number,
  weekday: Weekday,
): TimetableMeeting[] {
  return [...schedule.meetingsOnDay(week, weekday)].sort((a, b) => a.startPeriod - b.startPeriod);
}

const WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 7];

function classCells(schedule: TimetableSchedule, week: number): GridCursor[] {
  return WEEKDAYS.flatMap((weekday) =>
    classesOnDay(schedule, week, weekday).map(({ startPeriod }) => ({
      weekday,
      period: startPeriod,
    })),
  );
}

function periodsAway(meeting: TimetableMeeting, period: number): number {
  return Math.max(meeting.startPeriod - period, period - meeting.endPeriod, 0);
}

/** The class of that day closest to `period`; `period` itself on a day without classes. */
export function cursorOnDay(
  schedule: TimetableSchedule,
  week: number,
  weekday: Weekday,
  period: number,
): GridCursor {
  const [nearest] = classesOnDay(schedule, week, weekday).sort(
    (a, b) => periodsAway(a, period) - periodsAway(b, period),
  );
  return { weekday, period: nearest?.startPeriod ?? period };
}

/** The class in progress or the next one this week; today, or Monday on a free weekend, after that. */
export function todayGridCursor(
  schedule: TimetableSchedule,
  periods: readonly TimetablePeriod[],
  now: Date,
): GridCursor {
  const currentWeek = schedule.weekAt(now);
  const week = Math.max(1, currentWeek);
  const today = schedule.weekdayAt(now);
  const date = campusIsoDate(now);
  const isAhead = (weekday: Weekday, meeting: TimetableMeeting): boolean => {
    if (currentWeek < 1 || weekday > today) return true;
    const end = periods.find(({ period }) => period === meeting.endPeriod)?.end;
    return weekday === today && end !== undefined && campusDateTime(date, end) > now;
  };
  for (const weekday of WEEKDAYS) {
    const ahead = classesOnDay(schedule, week, weekday).find((m) => isAhead(weekday, m));
    if (ahead) return { weekday, period: ahead.startPeriod };
  }
  const firstPeriod = periods.length > 0 ? Math.min(...periods.map(({ period }) => period)) : 1;
  const free = today > 5 && schedule.meetingsOnDay(week, today).length === 0;
  return cursorOnDay(schedule, week, free ? 1 : today, firstPeriod);
}

/** The class before or after the cursor in the week, going on to the next day with classes. */
function moveToClass(
  schedule: TimetableSchedule,
  week: number,
  cursor: GridCursor,
  delta: -1 | 1,
): GridCursor {
  const from =
    schedule.meetingAt(week, cursor.weekday, cursor.period)?.startPeriod ?? cursor.period;
  const cells = classCells(schedule, week);
  const isPast = (cell: GridCursor): boolean =>
    ((cell.weekday - cursor.weekday) * 100 + cell.period - from) * delta > 0;
  return (delta === 1 ? cells.find(isPast) : cells.filter(isPast).at(-1)) ?? cursor;
}

export type GridKeyResult =
  | { kind: 'moveCursor'; cursor: GridCursor }
  | { kind: 'openDetail'; meeting: TimetableMeeting }
  | { kind: 'emptyCell' }
  | { kind: 'none' };

export function handleGridKey(
  key: string,
  cursor: GridCursor,
  tt: Timetable,
  week: number,
  weekOne?: string,
): GridKeyResult {
  const schedule = termSchedule(tt, weekOne);
  const day = key === KEY_ARROW_LEFT ? -1 : key === KEY_ARROW_RIGHT ? 1 : 0;
  if (day !== 0) {
    const weekday = Math.max(1, Math.min(7, cursor.weekday + day)) as Weekday;
    return { kind: 'moveCursor', cursor: cursorOnDay(schedule, week, weekday, cursor.period) };
  }
  if (key === KEY_ARROW_UP || key === KEY_ARROW_DOWN) {
    const delta = key === KEY_ARROW_UP ? -1 : 1;
    return { kind: 'moveCursor', cursor: moveToClass(schedule, week, cursor, delta) };
  }
  if (key === KEY_ENTER_CR || key === KEY_ENTER_LF) {
    const meeting = schedule.meetingAt(week, cursor.weekday, cursor.period);
    return meeting ? { kind: 'openDetail', meeting } : { kind: 'emptyCell' };
  }
  return { kind: 'none' };
}
