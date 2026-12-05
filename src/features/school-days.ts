import { schoolDayAdjustments, type Calendar } from '@nbtca/nbtcal';
import {
  createTimetableSchedule,
  type SchoolDayAdjustments,
  type Timetable,
  type TimetableSchedule,
} from '@nbtca/nbtcal/timetable';
import { peekSchoolCalendar } from './calendar.js';
import { addLocalDays, parseLocalMonday } from '../core/calendar-day.js';

const TERM_SPAN_DAYS = 26 * 7;
const memo = new WeakMap<Calendar, Map<string, SchoolDayAdjustments>>();

/** Days off and make-up days for the term that starts on `weekOneMonday`, from a school calendar. */
export function termSchoolDays(
  calendar: Pick<Calendar, 'inRange'>,
  weekOneMonday: string,
): SchoolDayAdjustments {
  const start = parseLocalMonday(weekOneMonday);
  return schoolDayAdjustments(calendar.inRange(start, addLocalDays(start, TERM_SPAN_DAYS)));
}

/** The term's school days from the cached school calendar; undefined when it has not been fetched yet. */
export function cachedSchoolDays(weekOneMonday: string): SchoolDayAdjustments | undefined {
  const calendar = peekSchoolCalendar();
  if (!calendar) return undefined;
  let byTerm = memo.get(calendar);
  if (!byTerm) {
    byTerm = new Map();
    memo.set(calendar, byTerm);
  }
  let days = byTerm.get(weekOneMonday);
  if (!days) {
    days = termSchoolDays(calendar, weekOneMonday);
    byTerm.set(weekOneMonday, days);
  }
  return days;
}

/** The timetable as it actually runs: weekly classes with the school's days off and make-up days applied. */
export function termSchedule(
  timetable: Timetable,
  weekOneMonday: string | undefined,
): TimetableSchedule {
  const schoolDays = weekOneMonday ? cachedSchoolDays(weekOneMonday) : undefined;
  return createTimetableSchedule(timetable, {
    ...(weekOneMonday ? { weekOneMonday } : {}),
    ...(schoolDays ? { schoolDays } : {}),
  });
}
