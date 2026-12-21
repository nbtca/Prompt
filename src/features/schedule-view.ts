import {
  campusDateTime,
  campusIsoDate,
  type Timetable,
  type TimetableSchedule,
  type Weekday,
} from '@nbtca/nbtcal/timetable';
import { renderNextClassBanner, renderTodayTimeline } from './schedule-render.js';
import {
  cachedTermKeys,
  loadCurrentPointer,
  loadTimetableCache,
  loadWeekOne,
} from './schedule-store.js';
import type { RecapTerm } from './term-recap.js';
import { sanitizeTimetable } from './timetable-sanitize.js';
import { termSchedule } from './school-days.js';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const satisfies readonly Weekday[];
const WEEK_MS = 7 * 86_400_000;

export interface CachedSchedule {
  timetable: Timetable;
  weekOneMonday: string;
}

function readTimetable(termKey: string): Timetable | null {
  const value = loadTimetableCache(termKey);
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<Timetable>;
  if (
    !Array.isArray(candidate.meetings) ||
    !Array.isArray(candidate.periods) ||
    !Array.isArray(candidate.unresolvedItems) ||
    !Array.isArray(candidate.calendarDays) ||
    !Array.isArray(candidate.warnings)
  ) {
    return null;
  }
  const fetchedAt = new Date(candidate.fetchedAt as unknown as string);
  if (Number.isNaN(fetchedAt.getTime())) return null;
  return sanitizeTimetable({ ...candidate, fetchedAt } as Timetable);
}

function loadCachedTimetable(): CachedSchedule | null {
  const pointer = loadCurrentPointer();
  if (!pointer) return null;
  const timetable = readTimetable(pointer.termKey);
  return timetable && { timetable, weekOneMonday: pointer.weekOneMonday };
}

/** Every timetable saved on this device, each with its week one when one was saved. */
export function cachedTerms(): RecapTerm[] {
  const terms: RecapTerm[] = [];
  for (const key of cachedTermKeys()) {
    try {
      const timetable = readTimetable(key);
      const weekOneMonday = loadWeekOne(key);
      if (timetable) terms.push({ timetable, ...(weekOneMonday ? { weekOneMonday } : {}) });
    } catch {
      // A corrupt cache file only costs that term its place in the recap.
    }
  }
  return terms;
}

export function peekSchedule(): CachedSchedule | null {
  try {
    return loadCachedTimetable();
  } catch {
    return null;
  }
}

function scheduleOf(cached: CachedSchedule): TimetableSchedule {
  return termSchedule(cached.timetable, cached.weekOneMonday);
}

export function nextClassLine(
  cached: CachedSchedule,
  now: Date = new Date(),
  cols = Number.POSITIVE_INFINITY,
): string {
  try {
    return renderNextClassBanner(scheduleOf(cached).next(now), now, cols, false);
  } catch {
    return '';
  }
}

export function todayLines(
  cached: CachedSchedule,
  now: Date = new Date(),
  cols = Number.POSITIVE_INFINITY,
): string[] {
  try {
    const schedule = scheduleOf(cached);
    const today = schedule.meetingsOnDay(schedule.weekAt(now), schedule.weekdayAt(now));
    return renderTodayTimeline(today, cached.timetable.periods, now, cols).split('\n');
  } catch {
    return [];
  }
}

/** True when the saved timetable has no class today; false on any other answer, including a broken cache. */
export function isRestDay(cached: CachedSchedule, now: Date = new Date()): boolean {
  try {
    const schedule = scheduleOf(cached);
    return schedule.meetingsOnDay(schedule.weekAt(now), schedule.weekdayAt(now)).length === 0;
  } catch {
    return false;
  }
}

export interface WeekAheadInfo {
  weekStart: string;
  classDays: boolean[];
}

export function weekAheadInfo(
  cached: CachedSchedule,
  now: Date = new Date(),
): WeekAheadInfo | null {
  try {
    const schedule = scheduleOf(cached);
    const week = schedule.weekAt(now);
    if (week < 1) return null;
    const classDays = WEEKDAYS.map((weekday) => schedule.meetingsOnDay(week, weekday).length > 0);
    const weekStart =
      campusDateTime(cached.weekOneMonday, '00:00').getTime() + (week - 1) * WEEK_MS;
    return { weekStart: campusIsoDate(new Date(weekStart)), classDays };
  } catch {
    return null;
  }
}
