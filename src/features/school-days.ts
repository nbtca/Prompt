import type { Calendar } from '@nbtca/nbtcal';
import type { Weekday } from '@nbtca/nbtcal/timetable';
import { addLocalDays } from '../core/calendar-day.js';

/** How the school calendar bends the weekly timetable: days off, and days that run another day's classes. */
export interface SchoolDays {
  /** Each campus date with no classes, and why. */
  off: ReadonlyMap<string, string>;
  /** Each campus date that runs the classes of another teaching week and weekday. */
  swaps: ReadonlyMap<string, { week: number; weekday: Weekday }>;
}

const DAY_OFF = /(?:放假|停课|休假)$/u;
const SWAP = /^上第([一二三四五六七八九十\d]+)周[（(]周([一二三四五六日天])[)）]的课$/u;
const WEEKDAYS: Record<string, Weekday> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
};
const DIGITS: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

/** Reads 七, 十二 or 12 as a number. */
export function chineseNumber(text: string): number | undefined {
  if (/^\d+$/.test(text)) return Number(text);
  const [tens, ones] = text.split('十') as [string, string | undefined];
  if (ones === undefined) return DIGITS[tens];
  const high = tens === '' ? 1 : DIGITS[tens];
  const low = ones === '' ? 0 : DIGITS[ones];
  return high === undefined || low === undefined ? undefined : high * 10 + low;
}

// All-day entries arrive as local midnights, so their dates come from local fields, not the campus zone.
const localIsoDate = (date: Date): string =>
  `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** The school's days off and make-up days between two instants, from its all-day calendar entries. */
export function schoolDays(calendar: Pick<Calendar, 'inRange'>, from: Date, to: Date): SchoolDays {
  const off = new Map<string, string>();
  const swaps = new Map<string, { week: number; weekday: Weekday }>();
  for (const event of calendar.inRange(from, to)) {
    if (!event.isAllDay) continue;
    const title = event.title?.trim() ?? '';
    const swap = SWAP.exec(title);
    if (swap) {
      const week = chineseNumber(swap[1] ?? '');
      const weekday = WEEKDAYS[swap[2] ?? ''];
      if (week !== undefined && weekday !== undefined) {
        swaps.set(localIsoDate(event.start), { week, weekday });
      }
      continue;
    }
    if (!DAY_OFF.test(title)) continue;
    const end = event.end ?? addLocalDays(event.start, 1);
    for (let day = event.start; day < end; day = addLocalDays(day, 1)) {
      off.set(localIsoDate(day), title);
    }
  }
  return { off, swaps };
}
