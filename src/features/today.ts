import type { Calendar } from '@nbtca/nbtcal';
import { campusDateTime, campusIsoDate, type TimetableMeeting } from '@nbtca/nbtcal/timetable';
import { eventEnd } from './calendar-query.js';
import { tidyCjkSpacing } from './calendar.js';
import type { CachedSchedule } from './schedule-view.js';
import { sanitizeTerminalLine } from '../core/text.js';
import { termSchedule } from './school-days.js';

const CAMPUS_CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function campusClock(date: Date): string {
  return CAMPUS_CLOCK.format(date);
}

export interface AgendaItem {
  kind: 'class' | 'event';
  title: string;
  location: string | null;
  start: Date;
  end: Date;
  allDay: boolean;
  /** The timetable slot behind a class. */
  meeting?: TimetableMeeting;
  /** The calendar entry behind an event. */
  uid?: string;
}

export function todayAgenda(
  schedule: CachedSchedule | null,
  calendar: Pick<Calendar, 'inRange'> | undefined,
  now: Date,
): AgendaItem[] {
  const today = campusIsoDate(now);
  const items: AgendaItem[] = [];
  if (schedule) {
    try {
      const occurrences = termSchedule(schedule.timetable, schedule.weekOneMonday).occurrences();
      for (const o of occurrences) {
        if (o.date !== today || o.end.getTime() <= now.getTime()) continue;
        items.push({
          kind: 'class',
          title: sanitizeTerminalLine(o.meeting.courseName),
          location: o.meeting.location ? sanitizeTerminalLine(o.meeting.location) : null,
          start: o.start,
          end: o.end,
          allDay: false,
          meeting: o.meeting,
        });
      }
    } catch {
      /* a broken timetable cache still lets events show */
    }
  }
  if (calendar) {
    const start = campusDateTime(today, '00:00');
    const end = new Date(start.getTime() + 86_400_000);
    for (const event of calendar.inRange(start, end)) {
      const finish = eventEnd(event);
      if (!event.isAllDay && finish.getTime() <= now.getTime()) continue;
      items.push({
        kind: 'event',
        title: tidyCjkSpacing(sanitizeTerminalLine(event.title ?? '')),
        location: event.location ? sanitizeTerminalLine(event.location) : null,
        start: event.start,
        end: finish,
        allDay: event.isAllDay,
        uid: event.uid,
      });
    }
  }
  return items.sort(
    (a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime(),
  );
}
