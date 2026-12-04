import {
  campusDateTime,
  createTimetableSchedule,
  type Timetable,
  type TimetableMeeting,
  type TimetableOccurrence,
} from '@nbtca/nbtcal/timetable';
import type { SchoolDays } from './school-days.js';

export interface CancelledSession {
  occurrence: TimetableOccurrence;
  reason: string;
}

export interface MovedSession {
  occurrence: TimetableOccurrence;
  /** The date the session would have been on without the make-up day. */
  from: string;
}

export interface CourseProgress {
  now: Date;
  held: number;
  total: number;
  live?: TimetableOccurrence;
  next?: TimetableOccurrence;
  /** Every session of the course this term, after days off and make-up days. */
  sessions: TimetableOccurrence[];
  cancelled: CancelledSession[];
  moved: MovedSession[];
  /** The course's other weekly slots, such as a second weekday or a make-up week. */
  others: TimetableMeeting[];
  termWeeks: number;
  currentWeek: number;
}

const sameSlot = (a: TimetableMeeting, b: TimetableMeeting): boolean =>
  a.courseName === b.courseName &&
  a.weekday === b.weekday &&
  a.startPeriod === b.startPeriod &&
  a.endPeriod === b.endPeriod;

function moveTo(occurrence: TimetableOccurrence, date: string): TimetableOccurrence {
  return {
    ...occurrence,
    date,
    start: campusDateTime(date, occurrence.startTime),
    end: campusDateTime(date, occurrence.endTime),
  };
}

/** Where a course stands this term, counted over every slot it has; undefined when the timetable cannot be scheduled. */
export function courseProgress(
  timetable: Timetable,
  weekOneMonday: string,
  meeting: TimetableMeeting,
  now: Date,
  days?: SchoolDays,
): CourseProgress | undefined {
  try {
    const schedule = createTimetableSchedule(timetable, { weekOneMonday });
    const at = now.getTime();
    const moves = new Map(
      [...(days?.swaps ?? [])].map(([date, slot]) => [`${slot.week}:${slot.weekday}`, date]),
    );
    const sessions: TimetableOccurrence[] = [];
    const cancelled: CancelledSession[] = [];
    const moved: MovedSession[] = [];
    for (const original of schedule.occurrences()) {
      if (original.meeting.courseName !== meeting.courseName) continue;
      const target = moves.get(`${original.week}:${original.meeting.weekday}`);
      const occurrence = target ? moveTo(original, target) : original;
      const reason = days?.off.get(occurrence.date);
      if (reason) {
        cancelled.push({ occurrence, reason });
        continue;
      }
      sessions.push(occurrence);
      if (target) moved.push({ occurrence, from: original.date });
    }
    sessions.sort((a, b) => a.start.getTime() - b.start.getTime());
    const live = sessions.find((o) => o.start.getTime() <= at && at < o.end.getTime());
    const next = sessions.find((o) => o.start.getTime() > at);
    return {
      now,
      held: sessions.filter((o) => o.end.getTime() <= at).length,
      total: sessions.length,
      ...(live ? { live } : {}),
      ...(next ? { next } : {}),
      sessions,
      cancelled,
      moved,
      others: timetable.meetings.filter(
        (m) => m.courseName === meeting.courseName && !sameSlot(m, meeting),
      ),
      termWeeks: Math.max(0, ...timetable.meetings.flatMap((m) => m.weeks)),
      currentWeek: schedule.weekAt(now),
    };
  } catch {
    return undefined;
  }
}
