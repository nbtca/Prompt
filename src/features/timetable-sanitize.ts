import type {
  AcademicTerm,
  CourseDetails,
  Timetable,
  TimetableUnresolvedItem,
} from '@nbtca/nbtcal/timetable';
import { sanitizeTerminalLine } from '../core/text.js';
import { termKey } from './schedule-store.js';

export function sanitizeAcademicTerm(term: AcademicTerm): AcademicTerm {
  termKey(term);
  return {
    ...term,
    academicYearLabel: sanitizeTerminalLine(term.academicYearLabel),
    semesterLabel: sanitizeTerminalLine(term.semesterLabel),
  };
}

function sanitizeUnresolvedItem(item: TimetableUnresolvedItem): TimetableUnresolvedItem {
  return {
    ...item,
    sourceFields: Object.fromEntries(
      Object.entries(item.sourceFields).map(([key, value]) => [key, sanitizeTerminalLine(value)]),
    ),
  };
}

const line = (value: string | null): string | null =>
  value === null ? null : sanitizeTerminalLine(value);

function sanitizeDetails(details: CourseDetails | undefined): { details?: CourseDetails } {
  if (!details) return {};
  return {
    details: {
      ...details,
      courseCode: line(details.courseCode),
      hours: details.hours.map((part) => ({ ...part, label: sanitizeTerminalLine(part.label) })),
      assessment: line(details.assessment),
      nature: line(details.nature),
      category: line(details.category),
      teachingMode: line(details.teachingMode),
      ...(details.teacherTitle === undefined
        ? {}
        : { teacherTitle: sanitizeTerminalLine(details.teacherTitle) }),
    },
  };
}

export function sanitizeTimetable(timetable: Timetable): Timetable {
  const untimedCourses = timetable.untimedCourses?.map((course) => ({
    ...course,
    courseName: sanitizeTerminalLine(course.courseName),
    teacherNames: course.teacherNames.map(sanitizeTerminalLine),
    campus: course.campus === null ? null : sanitizeTerminalLine(course.campus),
    location: course.location === null ? null : sanitizeTerminalLine(course.location),
    ...sanitizeDetails(course.details),
  }));
  return {
    ...timetable,
    meetings: timetable.meetings.map((meeting) => ({
      ...meeting,
      courseName: sanitizeTerminalLine(meeting.courseName),
      teacherNames: meeting.teacherNames.map(sanitizeTerminalLine),
      location: meeting.location === null ? null : sanitizeTerminalLine(meeting.location),
      ...sanitizeDetails(meeting.details),
    })),
    ...(untimedCourses === undefined ? {} : { untimedCourses }),
    unresolvedItems: timetable.unresolvedItems.map(sanitizeUnresolvedItem),
    periods: timetable.periods.map((period) => ({
      ...period,
      label: period.label === null ? null : sanitizeTerminalLine(period.label),
    })),
  };
}
