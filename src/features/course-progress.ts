import {
  createTimetableSchedule,
  type CancelledOccurrence,
  type SchoolDayAdjustments,
  type Timetable,
  type TimetableMeeting,
  type TimetableOccurrence,
} from '@nbtca/nbtcal/timetable';

export interface CourseProgress {
  now: Date;
  held: number;
  total: number;
  live?: TimetableOccurrence;
  next?: TimetableOccurrence;
  /** Every session of the course this term, after days off and make-up days. */
  sessions: TimetableOccurrence[];
  cancelled: CancelledOccurrence[];
  /** The course's other weekly slots, such as a second weekday or a make-up week. */
  others: TimetableMeeting[];
  termWeeks: number;
  currentWeek: number;
}

export const sameSlot = (a: TimetableMeeting, b: TimetableMeeting): boolean =>
  a.courseName === b.courseName &&
  a.weekday === b.weekday &&
  a.startPeriod === b.startPeriod &&
  a.endPeriod === b.endPeriod;

/** Where a course stands this term, counted over every slot it has; undefined when the timetable cannot be scheduled. */
export function courseProgress(
  timetable: Timetable,
  weekOneMonday: string,
  meeting: TimetableMeeting,
  now: Date,
  schoolDays?: SchoolDayAdjustments,
): CourseProgress | undefined {
  try {
    const schedule = createTimetableSchedule(timetable, {
      weekOneMonday,
      ...(schoolDays ? { schoolDays } : {}),
    });
    const at = now.getTime();
    const ofCourse = <T extends { meeting: TimetableMeeting }>(items: T[]): T[] =>
      items.filter((item) => item.meeting.courseName === meeting.courseName);
    const sessions = ofCourse(schedule.occurrences());
    const live = sessions.find((o) => o.start.getTime() <= at && at < o.end.getTime());
    const next = sessions.find((o) => o.start.getTime() > at);
    return {
      now,
      held: sessions.filter((o) => o.end.getTime() <= at).length,
      total: sessions.length,
      ...(live ? { live } : {}),
      ...(next ? { next } : {}),
      sessions,
      cancelled: ofCourse(schedule.cancelled()),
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
