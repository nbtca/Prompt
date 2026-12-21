import type { Timetable, TimetableOccurrence } from '@nbtca/nbtcal/timetable';
import { termSchedule } from './school-days.js';

const EARLY_START = '08:30';
const MINUTE_MS = 60_000;

export interface TermRecap {
  finished: boolean;
  classes: number;
  hours: number;
  courses: number;
  weeks: number;
  earlyClasses: number;
  busiestDay?: { date: string; classes: number; from: string; to: string };
  topCourse?: { name: string; hours: number };
  favoriteRoom?: { name: string; visits: number };
  progress: number;
  events?: number;
  /** Set for a calendar-year recap, with how many terms it drew from. */
  year?: { year: number; terms: number; complete?: boolean };
}

/** The calendar year a recap opened now looks back on: January still belongs to the year before. */
export function recapYear(now: Date): number {
  return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
}

/** From mid-December through January, when the home page offers the year recap. */
export function yearRecapSeason(now: Date): boolean {
  return now.getMonth() === 0 || (now.getMonth() === 11 && now.getDate() >= 15);
}

export interface RecapTerm {
  timetable: Timetable;
  weekOneMonday?: string;
}

type EventCounter = (start: Date, end: Date) => number;

function mostCommon<K>(counts: Map<K, number>): [K, number] | undefined {
  let best: [K, number] | undefined;
  for (const entry of counts) if (!best || entry[1] > best[1]) best = entry;
  return best;
}

function add<K>(counts: Map<K, number>, key: K, amount = 1): void {
  counts.set(key, (counts.get(key) ?? 0) + amount);
}

const DAY_MS = 86_400_000;

// Teaching week numbers restart every term, so a year counts weeks by the Monday they start on.
function mondayOf(o: TimetableOccurrence): number {
  const day = Date.parse(`${o.date}T00:00:00Z`);
  return day - ((new Date(day).getUTCDay() + 6) % 7) * DAY_MS;
}

const hoursOf = (minutes: number) => Math.round(minutes / 6) / 10;

function occurrencesOf(term: RecapTerm): TimetableOccurrence[] | undefined {
  try {
    return termSchedule(term.timetable, term.weekOneMonday).occurrences();
  } catch {
    return undefined;
  }
}

function summarize(
  all: readonly TimetableOccurrence[],
  now: Date,
  countEvents?: EventCounter,
): TermRecap | undefined {
  const held = all.filter((o) => o.end.getTime() <= now.getTime());
  const first = held[0];
  const last = held.at(-1);
  if (!first || !last) return undefined;

  const minutesByCourse = new Map<string, number>();
  const visitsByRoom = new Map<string, number>();
  const byDate = new Map<string, TimetableOccurrence[]>();
  let minutes = 0;
  let earlyClasses = 0;
  for (const o of held) {
    const length = (o.end.getTime() - o.start.getTime()) / MINUTE_MS;
    minutes += length;
    add(minutesByCourse, o.meeting.courseName, length);
    if (o.meeting.location) add(visitsByRoom, o.meeting.location);
    if (o.startTime < EARLY_START) earlyClasses += 1;
    const day = byDate.get(o.date) ?? [];
    day.push(o);
    byDate.set(o.date, day);
  }

  let busiestDay: TermRecap['busiestDay'];
  for (const [date, day] of byDate) {
    if (busiestDay && day.length <= busiestDay.classes) continue;
    const to = day.reduce((latest, o) => (o.endTime > latest ? o.endTime : latest), '');
    busiestDay = { date, classes: day.length, from: day[0]?.startTime ?? '', to };
  }

  const top = mostCommon(minutesByCourse);
  const room = mostCommon(visitsByRoom);
  return {
    finished: held.length === all.length,
    progress: held.length / all.length,
    classes: held.length,
    hours: hoursOf(minutes),
    courses: minutesByCourse.size,
    weeks: new Set(held.map(mondayOf)).size,
    earlyClasses,
    ...(busiestDay ? { busiestDay } : {}),
    ...(top ? { topCourse: { name: top[0], hours: hoursOf(top[1]) } } : {}),
    ...(room ? { favoriteRoom: { name: room[0], visits: room[1] } } : {}),
    ...(countEvents ? { events: countEvents(first.start, last.end) } : {}),
  };
}

/** Counts only classes that have ended by `now`, and only club events between the first and last of them. */
export function termRecap(
  timetable: Timetable,
  weekOneMonday: string,
  now: Date,
  countEvents?: EventCounter,
): TermRecap | undefined {
  const all = occurrencesOf({ timetable, weekOneMonday });
  return all && summarize(all, now, countEvents);
}

/**
 * The classes of every given term that fall in the calendar year, counted as one recap. Terms that
 * cannot be scheduled are left out; undefined when no class of the year has ended by `now`.
 */
export function yearRecap(
  terms: readonly RecapTerm[],
  year: number,
  now: Date,
  countEvents?: EventCounter,
): TermRecap | undefined {
  const prefix = `${year}-`;
  let used = 0;
  const all: TimetableOccurrence[] = [];
  for (const term of terms) {
    const inYear = (occurrencesOf(term) ?? []).filter((o) => o.date.startsWith(prefix));
    if (inYear.length === 0) continue;
    used += 1;
    all.push(...inYear);
  }
  all.sort((a, b) => a.start.getTime() - b.start.getTime());
  const recap = summarize(all, now, countEvents);
  return recap && { ...recap, year: { year, terms: used } };
}
