import type {
  Timetable,
  TimetableMeeting,
  TimetableOccurrence,
  TimetablePeriod,
  TimetableSchedule,
  TimetableUnresolvedItem,
  Weekday,
} from '@nbtca/nbtcal/timetable';
import { campusDateTime, campusIsoDate } from '@nbtca/nbtcal/timetable';
import { countdownParts, isCountdownUrgent, type Countdown } from './calendar-query.js';
import type { StudentExam } from '@nbtca/nbtcal/academic';
import type { CourseProgress } from './course-progress.js';
import { termSchedule } from './school-days.js';
import {
  c,
  type,
  space,
  glyph,
  MAX_FRAME_COLS,
  bodyWidth,
  raised,
  selectionWash,
} from '../core/theme.js';
import { pickIcon } from '../core/icons.js';
import { padEndV, truncate, visualWidth, wrapAnsiToVisualWidth } from '../core/text.js';
import { addLocalDays, parseLocalMonday } from '../core/calendar-day.js';
import { t, fmt, getCurrentLanguage, type Language } from '../i18n/index.js';

const ellipsis = (): string => pickIcon('…', '...');

function clip(text: string, width: number): string {
  return truncate(text, width, ellipsis());
}

export function formatClassCountdown(p: Countdown): string {
  const trans = t().timetable;
  if (p.past) return trans.nowLabel;
  const values = { days: String(p.days), hours: String(p.hours), minutes: String(p.minutes) };
  if (p.days > 0) return fmt(trans.countdownDays, values);
  if (p.hours > 0) return fmt(trans.countdownHours, values);
  return fmt(trans.countdownMinutes, values);
}

function formatMinutesLeft(end: Date, now: Date): string {
  const p = countdownParts(end, now);
  const minutes = p.days * 1440 + p.hours * 60 + p.minutes;
  return fmt(t().timetable.minutesRemaining, { minutes: String(minutes) });
}

function rangeLabel(start: string, end: string): string {
  return end ? `${start}${pickIcon('–', '-')}${end}` : start;
}

function span(m: TimetableMeeting, periods: readonly TimetablePeriod[]): string {
  const s = periods.find((p) => p.period === m.startPeriod)?.start ?? '';
  const e = periods.find((p) => p.period === m.endPeriod)?.end ?? '';
  return rangeLabel(s, e);
}

export function renderNextClassBanner(
  next: Pick<TimetableOccurrence, 'meeting' | 'start'> | null,
  now: Date,
  terminalCols = Number.POSITIVE_INFINITY,
  labelled = true,
): string {
  const trans = t();
  if (!next) return '';
  const cols = bodyWidth(terminalCols);
  const p = countdownParts(next.start, now);
  const when = formatClassCountdown(p);
  const styleWhen = isCountdownUrgent(p) ? c.warn : type.hint;
  const whenStyled = styleWhen(when);
  const dot = glyph.sep();
  const marker = type.active(glyph.dot());
  const separator = `  ${dot}  `;
  const detailedPrefix = labelled
    ? `${space.indent}${marker} ${type.label(trans.timetable.nextClass)}${separator}`
    : `${space.indent}${marker} `;
  const suffix = `${separator}${whenStyled}`;
  const courseName = next.meeting.courseName;
  const location = next.meeting.location ? `${separator}${next.meeting.location}` : '';
  const full = `${detailedPrefix}${type.body(courseName)}${location}${suffix}`;
  if (!Number.isFinite(cols) || visualWidth(full) <= cols) return full;

  const withoutLocation = `${detailedPrefix}${type.body(courseName)}${suffix}`;
  if (visualWidth(withoutLocation) <= cols) return withoutLocation;

  const prefixes = [detailedPrefix, `${space.indent}${marker} `, `${marker} `];
  for (const prefix of prefixes) {
    const courseWidth = Math.floor(cols - visualWidth(prefix) - visualWidth(suffix));
    if (courseWidth < 3) continue;
    return `${prefix}${type.body(clip(courseName, courseWidth))}${suffix}`;
  }

  const countdownOnly = [
    `${space.indent}${marker} ${whenStyled}`,
    `${marker} ${whenStyled}`,
    whenStyled,
  ].find((candidate) => visualWidth(candidate) <= cols);
  if (countdownOnly) return countdownOnly;

  const whenWidth = Math.max(0, Math.floor(cols));
  if (whenWidth === 0) return '';
  if (whenWidth >= 3) return styleWhen(clip(when, whenWidth));
  let compactWhen = '';
  for (const char of when) {
    if (visualWidth(compactWhen + char) > whenWidth) break;
    compactWhen += char;
  }
  return styleWhen(compactWhen);
}

export function weekdayShortLabel(wd: number): string {
  const trans = t();
  const labels = [
    trans.timetable.weekdayMon,
    trans.timetable.weekdayTue,
    trans.timetable.weekdayWed,
    trans.timetable.weekdayThu,
    trans.timetable.weekdayFri,
    trans.timetable.weekdaySat,
    trans.timetable.weekdaySun,
  ];
  return labels[wd - 1] ?? '';
}

function weekdayName(wd: number, weekday: 'short' | 'long'): string {
  return new Intl.DateTimeFormat(getCurrentLanguage() === 'zh' ? 'zh-CN' : 'en-US', {
    weekday,
    timeZone: 'UTC',
  }).format(Date.UTC(2024, 0, wd));
}

export function lineBudget(cols: number): number {
  return Number.isFinite(cols)
    ? Math.max(1, Math.min(Math.floor(cols), MAX_FRAME_COLS) - visualWidth(space.indent))
    : Number.POSITIVE_INFINITY;
}

interface TimelineDay {
  weekday: number;
  isToday: boolean;
}

function renderTimeline(
  meetings: readonly TimetableMeeting[],
  periods: readonly TimetablePeriod[],
  now: Date,
  day: TimelineDay,
  alwaysShowLocation: boolean,
  cursorPeriod?: number,
  cols = Number.POSITIVE_INFINITY,
): string {
  const trans = t();
  const width = lineBudget(cols);
  const fits = (line: string): boolean => visualWidth(line) <= width;
  const sorted = [...meetings].sort((a, b) => a.startPeriod - b.startPeriod);
  if (sorted.length === 0) {
    const empty = day.isToday
      ? trans.timetable.noClassToday
      : fmt(trans.timetable.noClassOnDay, { weekday: weekdayName(day.weekday, 'long') });
    return `${space.indent}${type.hint(empty)}`;
  }

  const today = campusIsoDate(now);
  const minute = Math.floor(now.getTime() / 60_000) * 60_000;
  const dot = glyph.sep();
  const rule = pickIcon('─', '-');
  const midConnector = pickIcon('┼', '+');
  const topConnector = pickIcon('┬', '+');
  const bottomConnector = pickIcon('┴', '+');

  const rows = sorted.map((m) => {
    const startStr = periods.find((p) => p.period === m.startPeriod)?.start ?? '00:00';
    const endStr = periods.find((p) => p.period === m.endPeriod)?.end ?? '23:59';
    const end = campusDateTime(today, endStr);
    const isLive =
      day.isToday && campusDateTime(today, startStr).getTime() <= minute && minute <= end.getTime();
    const isDone = day.isToday && minute > end.getTime();
    const minutesLeft = isLive ? formatMinutesLeft(end, now) : '';
    const statusText = isDone
      ? trans.timetable.classDone
      : isLive
        ? `${trans.timetable.classLive}  ${dot}  ${minutesLeft}`
        : '';
    const showLoc = alwaysShowLocation ? Boolean(m.location) : isLive && Boolean(m.location);
    return {
      m,
      startStr,
      isLive,
      isDone,
      minutesLeft,
      statusText,
      locationText: showLoc ? (m.location ?? '') : '',
    };
  });
  const nameColW = Math.max(...rows.map((row) => visualWidth(row.m.courseName)));
  const locationColW = Math.max(...rows.map((row) => visualWidth(row.locationText)));

  const lines = rows.map(
    ({ m, startStr, isLive, isDone, minutesLeft, statusText, locationText }, i) => {
      const isCursor =
        cursorPeriod !== undefined && m.startPeriod <= cursorPeriod && cursorPeriod <= m.endPeriod;
      const connector = i === 0 ? topConnector : midConnector;
      const marker = isLive ? type.active(pickIcon('▶', '>')) : ' ';
      const timeStyle = isDone ? type.muted : type.hint;
      const timeCol = `${marker}${timeStyle(startStr)} ${type.muted(`${rule}${connector}${rule}`)}`;
      const styleName = (name: string): string =>
        isLive ? type.active(name) : isDone ? type.muted(name) : type.body(name);

      const compactStatusText = isDone ? trans.timetable.classDone : minutesLeft;
      const renderLine = (
        name: string,
        status: string,
        location: string | undefined,
        currentTimeCol = timeCol,
        indent: string = space.indent,
      ): string => {
        const aligned = name === m.courseName;
        const locationW = aligned && status && location !== undefined ? locationColW : 0;
        const locationCol =
          location || locationW > 0 ? `   ${type.muted(padEndV(location ?? '', locationW))}` : '';
        const statusCol = status ? `   ${isLive ? type.active(status) : type.muted(status)}` : '';
        const shownName = aligned && (statusCol || locationCol) ? padEndV(name, nameColW) : name;
        const content = `${currentTimeCol} ${styleName(shownName)}${locationCol}${statusCol}`;
        return `${indent}${isCursor ? type.cursor(content) : content}`;
      };

      const whole = [
        renderLine(m.courseName, statusText, locationText),
        renderLine(m.courseName, statusText, undefined),
        renderLine(m.courseName, compactStatusText, undefined),
      ].find(fits);
      if (whole) return whole;

      for (const status of compactStatusText ? [compactStatusText, ''] : ['']) {
        const courseWidth = Math.floor(width - visualWidth(renderLine('', status, undefined)));
        if (courseWidth <= visualWidth(ellipsis())) continue;
        return renderLine(clip(m.courseName, courseWidth), status, undefined);
      }

      const compactTimeCol = `${marker}${timeStyle(startStr)}`;
      for (const indent of [space.indent, '']) {
        const courseWidth = Math.floor(
          width - visualWidth(renderLine('', '', undefined, compactTimeCol, indent)),
        );
        if (courseWidth <= visualWidth(ellipsis())) continue;
        return renderLine(clip(m.courseName, courseWidth), '', undefined, compactTimeCol, indent);
      }

      const timeOnly = [
        `${space.indent}${compactTimeCol}`,
        compactTimeCol,
        type.hint(startStr),
      ].find(fits);
      if (timeOnly) return timeOnly;
      return type.hint(startStr.slice(0, Math.max(0, Math.floor(width))));
    },
  );

  const last = sorted.at(-1);
  if (!last) return lines.join('\n');
  const lastEnd = periods.find((p) => p.period === last.endPeriod)?.end ?? '23:59';
  const endLine = [
    `${space.indent} ${type.hint(lastEnd)} ${type.muted(`${rule}${bottomConnector}${rule}`)} ${type.muted(trans.timetable.timelineEnd)}`,
    `${space.indent}${type.hint(lastEnd)} ${type.muted(`${rule}${bottomConnector}${rule}`)}`,
    `${space.indent}${type.hint(lastEnd)}`,
    type.hint(lastEnd),
  ].find(fits);
  lines.push(endLine ?? type.hint(lastEnd.slice(0, Math.max(0, Math.floor(width)))));

  return lines.join('\n');
}

export function renderTodayTimeline(
  meetings: readonly TimetableMeeting[],
  periods: readonly TimetablePeriod[],
  now: Date,
  cols = Number.POSITIVE_INFINITY,
): string {
  return renderTimeline(
    meetings,
    periods,
    now,
    { weekday: 0, isToday: true },
    true,
    undefined,
    cols,
  );
}

export function renderDayTimeline(
  meetings: readonly TimetableMeeting[],
  periods: readonly TimetablePeriod[],
  now: Date,
  day: TimelineDay,
  cursorPeriod?: number,
  cols = Number.POSITIVE_INFINITY,
): string {
  return renderTimeline(meetings, periods, now, day, true, cursorPeriod, cols);
}

export function renderDaySwitcher(
  selectedWeekday: number,
  todayWeekday: number,
  terminalCols = Number.POSITIVE_INFINITY,
): string {
  const cols = bodyWidth(terminalCols);
  const leftArrow = pickIcon('←', '<');
  const rightArrow = pickIcon('→', '>');
  const todayMark = pickIcon('•', '*');
  const selectedIndex = Math.max(0, Math.min(WEEKDAY_KEYS.length - 1, selectedWeekday - 1));
  const labels = WEEKDAY_KEYS.map((_, i) => {
    const wd = i + 1;
    const label = `${weekdayShortLabel(wd)}${wd === todayWeekday ? todayMark : ''}`;
    if (wd === selectedWeekday) return type.cursor(`[${label}]`);
    return type.hint(label);
  });
  const renderRange = (start: number, end: number): string =>
    `${space.indent}${type.hint(leftArrow)}  ${labels.slice(start, end).join('   ')}  ${type.hint(rightArrow)}`;
  const full = renderRange(0, labels.length);
  if (!Number.isFinite(cols) || visualWidth(full) <= cols) return full;

  let best: { start: number; end: number; count: number; imbalance: number } | undefined;
  for (let start = 0; start <= selectedIndex; start += 1) {
    for (let end = selectedIndex + 1; end <= labels.length; end += 1) {
      if (visualWidth(renderRange(start, end)) > cols) continue;
      const count = end - start;
      const imbalance = Math.abs(selectedIndex - start - (end - selectedIndex - 1));
      if (!best || count > best.count || (count === best.count && imbalance < best.imbalance)) {
        best = { start, end, count, imbalance };
      }
    }
  }
  if (best) return renderRange(best.start, best.end);

  const selected = labels[selectedIndex] ?? '';
  const selectedOnly = `${space.indent}${selected}`;
  return visualWidth(selectedOnly) <= cols ? selectedOnly : selected;
}

const WEEKDAY_KEYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const GAP_THRESHOLD_MINUTES = 30;

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((x) => Number.parseInt(x, 10));
  const hours = h !== undefined && Number.isFinite(h) ? h : 0;
  const minutes = m !== undefined && Number.isFinite(m) ? m : 0;
  return hours * 60 + minutes;
}

const MIN_COL_WIDTH = 6;

function spreadWidths(ideal: readonly number[], available: number): number[] {
  const widths = [...ideal];
  const target = Number.isFinite(available) ? available : Math.max(0, ...ideal) * ideal.length;
  let spare = target - widths.reduce((a, b) => a + b, 0);
  while (spare > 0 && widths.length > 0) {
    const narrowest = widths.indexOf(Math.min(...widths));
    widths[narrowest] = (widths[narrowest] ?? 0) + 1;
    spare -= 1;
  }
  return widths;
}

function shrinkWidths(
  ideal: readonly number[],
  floors: readonly number[],
  available: number,
): number[] {
  const base = ideal.map((w, i) => Math.min(w, Math.max(3, floors[i] ?? 3)));
  const spare = available - base.reduce((a, b) => a + b, 0);
  if (spare < 0) {
    const total = ideal.reduce((a, b) => a + b, 0);
    return ideal.map((w) => Math.max(3, Math.floor(w * (available / total))));
  }
  const wants = ideal.map((w, i) => w - (base[i] ?? 0));
  const wanted = wants.reduce((a, b) => a + b, 0);
  const widths = base.map((b, i) => b + Math.floor(((wants[i] ?? 0) * spare) / wanted));
  let left = available - widths.reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0; i = (i + 1) % widths.length) {
    if ((widths[i] ?? 0) < (ideal[i] ?? 0)) {
      widths[i] = (widths[i] ?? 0) + 1;
      left -= 1;
    }
  }
  return widths;
}

const GRID_SEP_W = 3;
const GRID_GAP_W = 2;
const GRID_CURSOR_TAIL_W = 1;

interface GridMetrics {
  rowHeadW: number;
  idealColWidths: number[];
  headerWidths: number[];
  totalIdealColW: number;
}

/** Each weekday's classes as they actually run, so a make-up day shows the classes it takes over. */
function meetingsByDay(schedule: TimetableSchedule, week: number): TimetableMeeting[][] {
  return WEEKDAY_KEYS.map((_, i) => schedule.meetingsOnDay(week, (i + 1) as Weekday));
}

function weekGridMetrics(
  timetable: Timetable,
  weekNumber: number,
  now: Date,
  weekOneMonday?: string,
): GridMetrics {
  const schedule = termSchedule(timetable, weekOneMonday);
  const byDay = meetingsByDay(schedule, weekNumber);
  const dates = weekDates(weekOneMonday, weekNumber);
  const todayWd = todayInWeek(schedule.weekdayAt(now), dates, now);
  const rowHeadW =
    timetable.periods.reduce((w, p) => Math.max(w, visualWidth(rangeLabel(p.start, p.end))), 0) +
    GRID_SEP_W;
  const headerWidths = WEEKDAY_KEYS.map(
    (_, i) =>
      visualWidth(`${weekdayShortLabel(i + 1)}${shortDate(dates[i])}`) +
      (i + 1 === todayWd ? visualWidth(pickIcon('•', '*')) : 0),
  );
  const idealColWidths = WEEKDAY_KEYS.map((_, i) => {
    const dayMeetings = byDay[i] ?? [];
    const nameW = dayMeetings.reduce((max, m) => Math.max(max, visualWidth(m.courseName)), 0);
    const locW = dayMeetings.reduce(
      (max, m) => Math.max(max, m.location ? visualWidth(m.location) : 0),
      0,
    );
    return Math.max(nameW + 1, locW + 1, headerWidths[i] ?? 0, MIN_COL_WIDTH);
  });
  return {
    rowHeadW,
    idealColWidths,
    headerWidths,
    totalIdealColW: idealColWidths.reduce((a, b) => a + b, 0),
  };
}

export function weekGridFullWidth(
  timetable: Timetable,
  weekNumber: number,
  now: Date,
  weekOneMonday?: string,
): number {
  const { rowHeadW, totalIdealColW } = weekGridMetrics(timetable, weekNumber, now, weekOneMonday);
  return (
    visualWidth(space.indent) * 2 + rowHeadW + totalIdealColW + 6 * GRID_GAP_W + GRID_CURSOR_TAIL_W
  );
}

/** The course name wrapped over a block's lines, leaving one for the place when there are two or more. */
function blockText(
  meeting: TimetableMeeting,
  width: number,
  height: number,
): { name: string[]; place: string } {
  const place = height > 1 && meeting.location ? clip(meeting.location, width) : '';
  const room = Math.max(1, height - (place ? 1 : 0));
  const wrapped = wrapAnsiToVisualWidth(meeting.courseName, width);
  if (wrapped.length <= room) return { name: wrapped, place };
  const name = wrapped.slice(0, room - 1);
  const rest = name.reduce(
    (text, line) => text.slice(line.length).trimStart(),
    meeting.courseName.trimStart(),
  );
  return { name: [...name, clip(rest, width)], place };
}

/** Draws classes as blocks on a week grid. A dense grid gives each period one line instead of two and shows only start times. */
export function renderWeekGrid(
  timetable: Timetable,
  weekNumber: number,
  now: Date,
  cols = 80,
  cursor?: { weekday: number; period: number },
  weekOneMonday?: string,
  dense = false,
): string {
  const schedule = termSchedule(timetable, weekOneMonday);
  const byDay = meetingsByDay(schedule, weekNumber);
  const dates = weekDates(weekOneMonday, weekNumber);
  const todayWd = todayInWeek(schedule.weekdayAt(now), dates, now);
  const todayMark = pickIcon('•', '*');
  const edge = pickIcon('▌', '|');
  const metrics = weekGridMetrics(timetable, weekNumber, now, weekOneMonday);
  const { idealColWidths, headerWidths, totalIdealColW } = metrics;
  const gapW = dense ? 1 : GRID_GAP_W;
  const rowHeadW = dense ? '00:00'.length + GRID_GAP_W : metrics.rowHeadW;
  const available = Math.max(
    0,
    lineBudget(cols) - visualWidth(space.indent) - rowHeadW - 6 * gapW - GRID_CURSOR_TAIL_W,
  );
  const colWidths =
    totalIdealColW <= available
      ? spreadWidths(idealColWidths, available)
      : shrinkWidths(idealColWidths, headerWidths, available);
  const gap = ' '.repeat(gapW);

  const header = WEEKDAY_KEYS.map((_, i) => {
    const wd = i + 1;
    const colW = colWidths[i] ?? 3;
    const day = `${weekdayShortLabel(wd)}${shortDate(dates[i])}${wd === todayWd ? todayMark : ''}`;
    const label = padEndV(clip(day, colW), colW);
    return wd === todayWd ? type.active(label) : type.hint(label);
  }).join(gap);
  const lines = [`${space.indent}${' '.repeat(rowHeadW)}${header}`];

  const sorted = [...timetable.periods].sort((a, b) => a.period - b.period);
  const rowsPerPeriod = dense ? 1 : 2;

  const cell = (wdIdx: number, period: number, row: number): string => {
    const wd = wdIdx + 1;
    const colW = colWidths[wdIdx] ?? 3;
    const isCursor = row === 0 && cursor?.weekday === wd && cursor.period === period;
    const meeting = byDay[wdIdx]?.find((m) => m.startPeriod <= period && period <= m.endPeriod);
    if (!meeting) {
      return isCursor
        ? type.active(`[${pickIcon('·', '.')}]`) + ' '.repeat(Math.max(0, colW - 3))
        : ' '.repeat(colW);
    }
    const block = sorted.filter(
      (p) => meeting.startPeriod <= p.period && p.period <= meeting.endPeriod,
    );
    const line = block.findIndex((p) => p.period === period) * rowsPerPeriod + row;
    const { name, place } = blockText(meeting, colW - 1, block.length * rowsPerPeriod);
    const text = name[line] ?? (line === name.length ? place : '');
    const isToday = wd === todayWd;
    if (isCursor) {
      const open = `[${text}`;
      const fits = visualWidth(open) < colW;
      const filled = selectionWash(type.active(fits ? padEndV(`${open}]`, colW) : open));
      return fits ? filled : filled + type.active(']');
    }
    const style = line >= name.length ? type.muted : isToday ? type.active : type.body;
    const content = `${isToday ? c.brand(edge) : type.muted(edge)}${style(padEndV(clip(text, colW - 1), colW - 1))}`;
    return isToday ? selectionWash(content) : raised(content);
  };

  sorted.forEach((p, i) => {
    for (let row = 0; row < rowsPerPeriod; row++) {
      const time = row > 0 ? '' : dense ? p.start : rangeLabel(p.start, p.end);
      const cells = WEEKDAY_KEYS.map((_, wdIdx) => {
        const drawn = cell(wdIdx, p.period, row);
        const over = visualWidth(drawn) - (colWidths[wdIdx] ?? 3);
        return wdIdx === 6 ? drawn : drawn + ' '.repeat(Math.max(0, gapW - over));
      }).join('');
      lines.push(`${space.indent}${type.hint(padEndV(time, rowHeadW))}${cells}`);
    }
    const next = sorted[i + 1];
    if (next && minutesOf(next.start) - minutesOf(p.end) > GAP_THRESHOLD_MINUTES) lines.push('');
  });
  return lines.join('\n');
}

/** One mark per period of the day, with a space where the timetable breaks for lunch or dinner. */
function periodBar(meeting: TimetableMeeting, periods: readonly TimetablePeriod[]): string {
  return periods
    .map((p, i) => {
      const next = periods[i + 1];
      const breaks = next && minutesOf(next.start) - minutesOf(p.end) > GAP_THRESHOLD_MINUTES;
      const busy = meeting.startPeriod <= p.period && p.period <= meeting.endPeriod;
      return (busy ? glyph.barFilled() : glyph.sep()) + (breaks ? ' ' : '');
    })
    .join('');
}

export function renderWeekAgenda(
  timetable: Timetable,
  weekNumber: number,
  now: Date,
  cols = Number.POSITIVE_INFINITY,
  cursor?: { weekday: number; period: number },
  oneLinePerDay = false,
  weekOneMonday?: string,
): string[] {
  const schedule = termSchedule(timetable, weekOneMonday);
  const width = lineBudget(cols);
  const todayMark = pickIcon('•', '*');
  const dot = glyph.sep();
  const pointer = glyph.cursor();
  const dates = weekDates(weekOneMonday, weekNumber);
  const today = campusIsoDate(now);
  const todayWd = todayInWeek(schedule.weekdayAt(now), dates, now);
  const labels = WEEKDAY_KEYS.map(
    (_, i) =>
      `${weekdayShortLabel(i + 1)}${oneLinePerDay ? '' : shortDate(dates[i])}${i + 1 === todayWd ? todayMark : ''}`,
  );
  const isOver = (wd: number, m: TimetableMeeting): boolean => {
    const date = dates[wd - 1];
    if (date === undefined) return false;
    if (date !== today) return date < today;
    const end = timetable.periods.find((p) => p.period === m.endPeriod)?.end;
    return end !== undefined && campusDateTime(date, end).getTime() <= now.getTime();
  };
  const labelW = Math.max(...labels.map(visualWidth));
  const nameColW = Math.max(
    0,
    ...schedule.meetingsInWeek(weekNumber).map((m) => visualWidth(m.courseName)),
  );
  const lines: string[] = [];
  const sortedPeriods = [...timetable.periods].sort((a, b) => a.period - b.period);
  const placeColW = Math.max(
    0,
    ...schedule.meetingsInWeek(weekNumber).map((m) => visualWidth(m.location ?? '')),
  );

  WEEKDAY_KEYS.forEach((_, i) => {
    const wd = i + 1;
    const meetings = [...schedule.meetingsOnDay(weekNumber, wd as Weekday)].sort(
      (a, b) => a.startPeriod - b.startPeriod,
    );
    const isSelected = (m: TimetableMeeting): boolean =>
      cursor?.weekday === wd && m.startPeriod <= cursor.period && cursor.period <= m.endPeriod;
    const selectedIndex = Math.max(0, meetings.findIndex(isSelected));
    const label = padEndV(labels[i] ?? '', labelW);
    const head = (row: number): string => {
      const mark =
        cursor?.weekday === wd && row === selectedIndex
          ? type.active(pointer)
          : ' '.repeat(visualWidth(pointer));
      const day =
        row > 0 ? ' '.repeat(labelW) : wd === todayWd ? type.active(label) : type.hint(label);
      return `${space.indent}${mark} ${day}  `;
    };
    const room = Math.max(1, width - visualWidth(head(0)));
    const nameStyle = (m: TimetableMeeting): ((value: string) => string) =>
      isSelected(m) ? type.active : isOver(wd, m) ? type.muted : type.body;

    if (meetings.length === 0) {
      lines.push(`${head(0)}${type.muted(dot)}`);
      return;
    }

    if (oneLinePerDay) {
      let used = 0;
      let text = '';
      for (const [index, m] of meetings.entries()) {
        const sep = index === 0 ? '' : `  ${dot}  `;
        const left = room - used - visualWidth(sep);
        if (left < 2) {
          if (used + visualWidth(ellipsis()) + 1 <= room) text += ` ${type.hint(ellipsis())}`;
          break;
        }
        const name = clip(m.courseName, left);
        text += `${type.hint(sep)}${nameStyle(m)(name)}`;
        used += visualWidth(sep) + visualWidth(name);
      }
      lines.push(`${head(0)}${text}`);
      return;
    }

    meetings.forEach((m, row) => {
      const start = timetable.periods.find((p) => p.period === m.startPeriod)?.start ?? '';
      const ranged = `${span(m, timetable.periods)} `;
      const time =
        room - visualWidth(ranged) >= nameColW + 3 + visualWidth(m.location ?? '')
          ? ranged
          : `${start} `;
      const nameRoom = room - visualWidth(time);
      const location = m.location ?? '';
      const nameW = [nameColW, visualWidth(m.courseName)].find(
        (w) => w + 3 + visualWidth(location) <= nameRoom,
      );
      const body =
        location && nameW !== undefined
          ? `${nameStyle(m)(padEndV(m.courseName, nameW))}   ${type.muted(location)}`
          : nameStyle(m)(clip(m.courseName, Math.max(1, nameRoom)));
      const timeStyle = isOver(wd, m) && !isSelected(m) ? type.muted : type.hint;
      const bar = periodBar(m, sortedPeriods);
      const barColumn = nameColW + (placeColW > 0 ? 3 + placeColW : 0) + 3;
      const showsBar = time === ranged && barColumn + visualWidth(bar) <= nameRoom;
      const barStyle = isOver(wd, m) ? type.muted : wd === todayWd ? c.brand : type.hint;
      lines.push(
        `${head(row)}${timeStyle(time)}${showsBar ? padEndV(body, barColumn) + barStyle(bar) : body}`,
      );
    });
  });
  for (const course of timetable.untimedCourses ?? []) {
    if (!course.weeks.includes(weekNumber)) continue;
    const mark = type.hint(pickIcon('◇', '*'));
    const text = `${course.courseName}  ${dot}  ${t().timetable.untimedNote}`;
    lines.push(
      `${space.indent}${' '.repeat(visualWidth(pointer))} ${mark} ${type.body(clip(text, Math.max(1, width - visualWidth(pointer) - 4)))}`,
    );
  }
  return lines;
}

function teachingDate(weekOneMonday: string, week: number, weekday: number): string {
  const monday = campusDateTime(weekOneMonday, '12:00').getTime();
  return campusIsoDate(new Date(monday + ((week - 1) * 7 + weekday - 1) * 86_400_000));
}

function weekDates(weekOneMonday: string | undefined, week: number): (string | undefined)[] {
  return WEEKDAY_KEYS.map((_, i) =>
    weekOneMonday === undefined ? undefined : teachingDate(weekOneMonday, week, i + 1),
  );
}

/** Today's weekday when the shown week contains today; 0 when another week is shown. */
function todayInWeek(weekday: number, dates: readonly (string | undefined)[], now: Date): number {
  if (dates.every((date) => date === undefined)) return weekday;
  return dates.indexOf(campusIsoDate(now)) + 1;
}

function shortDate(iso: string | undefined): string {
  return iso === undefined ? '' : ` ${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
}

/** "本周 · 第 10 周 · 11/16–11/22", naming the week relative to now when it is adjacent. */
export function weekTitle(
  weekOneMonday: string | undefined,
  week: number,
  currentWeek: number,
): string {
  const trans = t().timetable;
  const relative =
    week === currentWeek
      ? trans.hubWeek
      : week === currentWeek + 1
        ? trans.weekNext
        : week === currentWeek - 1
          ? trans.weekPrevious
          : undefined;
  const dates = weekDates(weekOneMonday, week);
  const first = dates[0];
  const last = dates[6];
  const range =
    first && last ? rangeLabel(shortDate(first).trim(), shortDate(last).trim()) : undefined;
  return [relative, fmt(trans.weekLabel2, { week: String(week) }), range]
    .filter((part) => part !== undefined)
    .join(`  ${glyph.sep()}  `);
}

/** Lists weeks with runs of three or more collapsed, such as "1, 3, 5–17". */
function formatWeekRange(weeks: readonly number[]): string {
  const sorted = [...new Set(weeks)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let index = 0; index < sorted.length;) {
    let end = index;
    while (sorted[end + 1] === (sorted[end] ?? 0) + 1) end += 1;
    const first = String(sorted[index]);
    if (end - index >= 2) parts.push(rangeLabel(first, String(sorted[end])));
    else parts.push(...sorted.slice(index, end + 1).map(String));
    index = end + 1;
  }
  return parts.join(t().timetable.listSeparator);
}

type WeekState = 'held' | 'ahead' | 'moved' | 'off' | 'none';

const WEEK_MARKS: Record<WeekState, () => string> = {
  held: () => c.brand(pickIcon('■', '#')),
  ahead: () => type.body(pickIcon('□', 'o')),
  moved: () => c.accent(pickIcon('↻', '~')),
  off: () => c.warn(pickIcon('×', 'x')),
  none: () => type.muted(pickIcon('·', '.')),
};

function weekStates(progress: CourseProgress): WeekState[] {
  const at = progress.now.getTime();
  return Array.from({ length: progress.termWeeks }, (_, index) => {
    const week = index + 1;
    const sessions = progress.sessions.filter((o) => o.week === week);
    if (sessions.some((o) => o.rescheduledFrom !== undefined && o.end.getTime() > at)) {
      return 'moved';
    }
    if (sessions.length > 0) {
      return sessions.every((o) => o.end.getTime() <= at) ? 'held' : 'ahead';
    }
    return progress.cancelled.some((o) => o.week === week) ? 'off' : 'none';
  });
}

/** One cell per teaching week with numbers above and a key below, naming only the marks that appear. */
function weekTimeline(progress: CourseProgress): string[] {
  const trans = t().timetable;
  const states = weekStates(progress);
  const width = states.length * 2 - 1;
  let ruler = '';
  for (let week = 1; week <= states.length; week += week === 1 ? 4 : 5) {
    const label = String(week);
    const at = (week - 1) * 2;
    if (at >= ruler.length && at + label.length <= width) ruler = ruler.padEnd(at) + label;
  }
  const current = progress.currentWeek;
  const cells = states.map((state, index) => {
    if (index + 1 !== current) return WEEK_MARKS[state]();
    return state === 'none' ? type.active(pickIcon('▪', '*')) : type.active(pickIcon('◆', '@'));
  });
  const present = new Set(states);
  const legend: string[] = [];
  if (present.has('held'))
    legend.push(`${WEEK_MARKS.held()} ${type.muted(trans.detailLegendHeld)}`);
  if (current >= 1 && current <= states.length) {
    legend.push(`${type.active(pickIcon('◆', '@'))} ${type.muted(trans.detailLegendNow)}`);
  }
  if (present.has('ahead')) {
    legend.push(`${WEEK_MARKS.ahead()} ${type.muted(trans.detailLegendAhead)}`);
  }
  if (present.has('moved')) {
    legend.push(`${WEEK_MARKS.moved()} ${type.muted(trans.detailLegendMoved)}`);
  }
  if (present.has('off')) legend.push(`${WEEK_MARKS.off()} ${type.muted(trans.detailLegendOff)}`);
  return [type.muted(ruler), cells.join(' '), legend.join('   ')];
}

function progressBar(progress: CourseProgress, width: number): string {
  const filled = Math.round((progress.held / progress.total) * width);
  const done = pickIcon('━', '=');
  const rest = pickIcon('─', '-');
  return `${c.brand(done.repeat(filled))}${c.rule(rest.repeat(width - filled))}`;
}

function periodLabel(meeting: TimetableMeeting): string {
  const trans = t().timetable;
  return meeting.startPeriod === meeting.endPeriod
    ? fmt(trans.detailPeriod, { period: meeting.startPeriod })
    : fmt(trans.detailPeriods, {
        periods: rangeLabel(String(meeting.startPeriod), String(meeting.endPeriod)),
      });
}

function sessionMinutes(meeting: TimetableMeeting, periods: readonly TimetablePeriod[]): number {
  const start = periods.find((p) => p.period === meeting.startPeriod)?.start;
  const end = periods.find((p) => p.period === meeting.endPeriod)?.end;
  if (!start || !end) return 0;
  const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
  return Math.max(0, minutes(end) - minutes(start));
}

function isoWeekdayOf(iso: string): number {
  return ((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

function calendarDay(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`).toLocaleDateString(
    getCurrentLanguage() === 'zh' ? 'zh-CN' : 'en-US',
    { month: 'short', day: 'numeric', timeZone: 'UTC' },
  );
  return `${date} ${weekdayName(isoWeekdayOf(iso), 'short')}`;
}

function sessionDay(iso: string, now: Date): string {
  const trans = t().timetable;
  if (iso === campusIsoDate(now)) return trans.detailToday;
  if (iso === campusIsoDate(new Date(now.getTime() + 86_400_000))) return trans.detailTomorrow;
  return calendarDay(iso);
}

/** The line under the title: the class in progress, the next one, or that the course is over. */
function heroLine(progress: CourseProgress, dot: string): string {
  const trans = t().timetable;
  if (progress.live) {
    const minutes = Math.max(
      1,
      Math.ceil((progress.live.end.getTime() - progress.now.getTime()) / 60_000),
    );
    return `${c.success(pickIcon('●', '*'))} ${type.heading(fmt(trans.detailLiveNow, { minutes }))}`;
  }
  if (!progress.next) return type.muted(trans.detailEnded);
  const parts = countdownParts(progress.next.start, progress.now);
  const countdown = formatClassCountdown(parts);
  const when = `${sessionDay(progress.next.date, progress.now)} ${progress.next.startTime}`;
  const mark = isCountdownUrgent(parts) ? c.warn(pickIcon('▸', '>')) : c.brand(pickIcon('▸', '>'));
  return `${mark} ${type.muted(trans.detailNext)}  ${type.heading(when)}${type.muted(dot + countdown)}`;
}

function examValue(exam: StudentExam, now: Date): string[] {
  const records = t().records;
  const clock = (date: Date) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(date);
  const time =
    exam.start && exam.end
      ? `${sessionDay(campusIsoDate(exam.start), now)} ${rangeLabel(clock(exam.start), clock(exam.end))}`
      : (exam.timeText ?? records.timeUnavailable);
  return [
    time,
    ...(exam.start && exam.start > now
      ? [formatClassCountdown(countdownParts(exam.start, now))]
      : []),
    ...(exam.location ? [exam.location] : []),
    ...(exam.seat ? [fmt(records.seat, { value: exam.seat })] : []),
  ];
}

function joinSegments(value: string | readonly string[], dot: string, width: number): string[] {
  const segments = typeof value === 'string' ? [value] : value;
  const lines: string[] = [];
  let current = '';
  for (const segment of segments) {
    const joined = current ? `${current}${dot}${segment}` : segment;
    if (!current || visualWidth(joined) <= width) {
      current = joined;
      continue;
    }
    lines.push(current);
    current = segment;
  }
  if (current) lines.push(current);
  return lines.flatMap((line) => wrapAnsiToVisualWidth(type.body(line), width));
}

interface DetailRow {
  label: string;
  /** Segments joined by a separator dot; lines break between segments before inside one. */
  value: string | readonly string[];
  /** Pre-styled lines under the value, dropped together when any does not fit. */
  below?: readonly string[];
}

const PROGRESS_BAR_CELLS = 16;

/** "3 学分 · 48 学时（讲课 16 + 上机 32）· 考试 · 专业 · 双语教学", leaving out what the timetable lacks. */
function courseFacts(meeting: TimetableMeeting): string[] {
  const details = meeting.details;
  if (!details) return [];
  const trans = t().timetable;
  const number = (value: number) => String(Number(value.toFixed(1)));
  const split =
    details.hours.length > 1
      ? fmt(trans.detailHoursSplit, {
          parts: details.hours
            .map(({ label, hours }) => `${label.replace(/学时$/u, '')} ${number(hours)}`)
            .join(' + '),
        })
      : '';
  return [
    ...(details.credits === null
      ? []
      : [fmt(trans.detailCredits, { credits: number(details.credits) })]),
    ...(details.totalHours === null
      ? []
      : [`${fmt(trans.detailHours, { hours: number(details.totalHours) })}${split}`]),
    ...[
      details.assessment,
      details.nature && fmt(trans.detailNature, { nature: details.nature }),
      details.teachingMode,
      details.enrollment && fmt(trans.detailEnrollment, { count: details.enrollment }),
    ].filter((part): part is string => Boolean(part)),
  ];
}

export function renderMeetingDetail(
  meeting: TimetableMeeting,
  periods: readonly TimetablePeriod[],
  cols = Number.POSITIVE_INFINITY,
  progress?: CourseProgress,
  exam?: StudentExam,
): string {
  const trans = t();
  const dot = `  ${glyph.sep()}  `;
  const minutes = sessionMinutes(meeting, periods);
  const rows: DetailRow[] = [
    {
      label: trans.timetable.detailTime,
      value: [
        `${weekdayName(meeting.weekday, 'short')} ${span(meeting, periods)}`,
        periodLabel(meeting),
        ...(minutes > 0 ? [fmt(trans.timetable.detailMinutes, { minutes })] : []),
      ],
    },
  ];
  if (meeting.location)
    rows.push({ label: trans.timetable.detailLocation, value: meeting.location });
  const facts = courseFacts(meeting);
  if (facts.length > 0) rows.push({ label: trans.timetable.detailCourse, value: facts });
  if (meeting.teacherNames.length > 0) {
    rows.push({
      label: trans.timetable.detailTeacher,
      value: [
        meeting.teacherNames.join(trans.timetable.teacherSeparator),
        meeting.details?.teacherTitle?.replace(/[（(]高校[)）]/gu, ''),
      ]
        .filter(Boolean)
        .join(dot),
    });
  }
  if (progress && progress.total > 0) {
    rows.push({
      label: trans.timetable.detailProgress,
      value: `${progressBar(progress, PROGRESS_BAR_CELLS)}  ${fmt(
        trans.timetable.detailProgressValue,
        { held: progress.held, left: progress.total - progress.held },
      )}`,
    });
  }
  rows.push({
    label: trans.timetable.detailWeeks,
    value:
      progress && progress.currentWeek >= 1 && progress.currentWeek <= progress.termWeeks
        ? [
            formatWeekRange(meeting.weeks),
            fmt(trans.timetable.detailCurrentWeek, { week: progress.currentWeek }),
          ]
        : formatWeekRange(meeting.weeks),
    ...(progress && progress.termWeeks > 1 ? { below: weekTimeline(progress) } : {}),
  });
  if (progress && progress.cancelled.length > 0) {
    rows.push({
      label: trans.timetable.detailCancelled,
      value: progress.cancelled.map(({ date, reason }) => `${calendarDay(date)} ${reason}`),
    });
  }
  const moved = (progress?.sessions ?? []).flatMap((session) =>
    session.rescheduledFrom ? [{ date: session.date, from: session.rescheduledFrom }] : [],
  );
  if (moved.length > 0) {
    rows.push({
      label: trans.timetable.detailMoved,
      value: moved.map(({ date, from }) =>
        fmt(trans.timetable.detailMovedValue, { date: calendarDay(date), from: calendarDay(from) }),
      ),
    });
  }
  if (exam)
    rows.push({
      label: trans.timetable.detailExam,
      value: examValue(exam, progress?.now ?? new Date()),
    });
  for (const other of progress?.others ?? []) {
    rows.push({
      label: trans.timetable.detailAlso,
      value: [
        `${weekdayName(other.weekday, 'short')} ${span(other, periods)}`,
        fmt(trans.timetable.detailWeeksValue, { weeks: formatWeekRange(other.weeks) }),
      ],
    });
  }

  const width = bodyWidth(cols);
  const indent = visualWidth(space.indent) < width ? space.indent : '';
  const contentWidth = Math.max(1, width - visualWidth(indent));
  const labelWidth = rows.reduce((w, { label }) => Math.max(w, visualWidth(label)), 0);
  const kind =
    meeting.kind === 'regular'
      ? ''
      : meeting.kind === 'practice'
        ? trans.timetable.detailKindPractice
        : trans.timetable.detailKindOther;
  const badges = [
    ...(kind ? [c.accent(`[${kind}]`)] : []),
    ...(meeting.details?.retake ? [c.warn(`[${trans.timetable.detailRetake}]`)] : []),
  ];
  const badge = badges.length > 0 ? `  ${badges.join(' ')}` : '';
  const title = wrapAnsiToVisualWidth(
    `${type.heading(meeting.courseName)}${badge}`,
    contentWidth,
  ).map((part) => `${indent}${part}`);
  const lines = [...title];
  if (progress) {
    lines.push(
      ...wrapAnsiToVisualWidth(heroLine(progress, dot), contentWidth).map(
        (part) => `${indent}${part}`,
      ),
    );
  }
  lines.push('');

  for (const { label, value, below } of rows) {
    const inlinePrefix = `${indent}${type.label(padEndV(label, labelWidth))}   `;
    const inlineValueWidth = width - visualWidth(inlinePrefix);
    if (!Number.isFinite(width) || inlineValueWidth >= 12) {
      const parts = joinSegments(value, dot, inlineValueWidth);
      const continuation = ' '.repeat(visualWidth(inlinePrefix));
      lines.push(
        ...parts.map((part, index) => `${index === 0 ? inlinePrefix : continuation}${part}`),
      );
      if (below?.every((line) => visualWidth(continuation + line) <= width)) {
        lines.push(...below.map((line) => continuation + line));
      }
      continue;
    }

    lines.push(
      ...wrapAnsiToVisualWidth(type.label(label), contentWidth).map((part) => `${indent}${part}`),
    );
    const valueIndent = visualWidth(indent) + 2 < width ? `${indent}  ` : indent;
    const valueWidth = Math.max(1, width - visualWidth(valueIndent));
    lines.push(...joinSegments(value, dot, valueWidth).map((part) => `${valueIndent}${part}`));
  }
  return lines.join('\n');
}

export function renderUnresolvedItems(
  items: readonly TimetableUnresolvedItem[],
  cols = Number.POSITIVE_INFINITY,
): string {
  const trans = t();
  const width = bodyWidth(cols);
  const indent = visualWidth(space.indent) < width ? space.indent : '';
  const contentWidth = Math.max(1, width - visualWidth(indent));
  if (items.length === 0) {
    return wrapAnsiToVisualWidth(type.hint(trans.timetable.unresolvedEmpty), contentWidth)
      .map((part) => `${indent}${part}`)
      .join('\n');
  }
  const dot = glyph.sep();
  const lines: string[] = [];
  for (const item of items) {
    const name = item.sourceFields.kcmc ?? trans.timetable.unresolvedUnknownItem;
    const detail = item.sourceFields.sjkcgs ?? item.sourceFields.qsjsz ?? '';
    const full = `${indent}${type.body(name)}${detail ? `  ${dot}  ${type.hint(detail)}` : ''}`;
    if (!Number.isFinite(width) || visualWidth(full) <= width) {
      lines.push(full);
      continue;
    }

    lines.push(
      ...wrapAnsiToVisualWidth(type.body(name), contentWidth).map((part) => `${indent}${part}`),
    );
    if (!detail) continue;
    const detailPrefix =
      visualWidth(indent) + 2 < width ? `${indent}${type.hint(`${dot} `)}` : indent;
    const detailWidth = Math.max(1, width - visualWidth(detailPrefix));
    const continuation = ' '.repeat(visualWidth(detailPrefix));
    lines.push(
      ...wrapAnsiToVisualWidth(type.hint(detail), detailWidth).map(
        (part, index) => `${index === 0 ? detailPrefix : continuation}${part}`,
      ),
    );
  }
  return lines.join('\n');
}

const DENSITY_HEIGHT = 5;
const DENSITY_COL = 3;
const BAR_RAMP = [' ', '▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

function barGlyph(eighths: number): string {
  const fill = Math.max(0, Math.min(8, eighths));
  return pickIcon(BAR_RAMP[fill] ?? ' ', fill >= 4 ? '#' : fill > 0 ? '_' : ' ');
}

function weekStartDate(weekOneMonday: string, week: number): Date {
  return addLocalDays(parseLocalMonday(weekOneMonday), (week - 1) * 7);
}

function densityMonthText(
  weekOneMonday: string,
  startWeek: number,
  count: number,
  lang: Language,
  maxWidth: number,
): string {
  let text = '';
  let visualCol = 0;
  let previousMonth = -1;
  for (let index = 0; index < count; index += 1) {
    const date = weekStartDate(weekOneMonday, startWeek + index);
    const month = date.getMonth();
    if (month === previousMonth) continue;
    previousMonth = month;
    const label = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
      month: 'short',
    }).format(date);
    const targetCol = index * DENSITY_COL;
    if (targetCol < visualCol || targetCol + visualWidth(label) > maxWidth) continue;
    text += ' '.repeat(targetCol - visualCol) + label;
    visualCol = targetCol + visualWidth(label);
  }
  return text;
}

function densityMarkerLines(index: number, width: number, marker: string, label: string): string[] {
  const markerCol = index * DENSITY_COL;
  const after = `${' '.repeat(markerCol)}${marker} ${label}`;
  if (visualWidth(after) <= width) return [after];
  const beforeStart = markerCol - visualWidth(label) - 1;
  if (beforeStart >= 0) return [`${' '.repeat(beforeStart)}${label} ${marker}`];
  return [`${' '.repeat(markerCol)}${marker}`, label];
}

export function renderTermDensity(
  meetings: readonly TimetableMeeting[],
  weekOneMonday: string,
  currentWeek: number,
  cols = Number.POSITIVE_INFINITY,
): string {
  const trans = t().timetable;
  const lang = getCurrentLanguage();
  const width = bodyWidth(cols);
  const indent = visualWidth(space.indent) < width ? space.indent : '';
  const contentWidth = Math.max(1, width - visualWidth(indent));
  const wrap = (text: string): string[] =>
    wrapAnsiToVisualWidth(text, contentWidth).map((part) => `${indent}${part}`);
  const lines = wrap(type.heading(trans.termDensityTitle));

  const allWeeks = meetings.flatMap((m) => m.weeks);
  if (allWeeks.length === 0) {
    return [...lines, ...wrap(type.hint(trans.termDensityEmpty))].join('\n');
  }
  const firstWeek = Math.min(1, ...allWeeks);
  const slots = Array.from({ length: Math.max(...allWeeks) - firstWeek + 1 }, (_, index) =>
    meetings.reduce(
      (sum, m) =>
        m.weeks.includes(firstWeek + index) ? sum + m.endPeriod - m.startPeriod + 1 : sum,
      0,
    ),
  );
  const busy = slots.filter((value) => value > 0);
  const low = Math.min(...busy);
  const high = Math.max(...busy);
  const current = currentWeek - firstWeek;
  const currentSlots = slots[current];
  const freeWeeks = slots.length - busy.length;
  const summary = [
    fmt(trans.termDensityWeeks, { weeks: String(slots.length) }),
    ...(freeWeeks > 0 ? [fmt(trans.termDensityFreeWeeks, { count: String(freeWeeks) })] : []),
    fmt(trans.termDensityPerWeek, {
      periods: low === high ? String(high) : rangeLabel(String(low), String(high)),
    }),
    ...(currentSlots === undefined
      ? []
      : [fmt(trans.termDensityCurrent, { periods: String(currentSlots) })]),
  ];
  const summaryLines: string[] = [];
  for (const part of summary) {
    const joined = `${summaryLines.at(-1) ?? ''}  ${glyph.sep()}  ${part}`;
    if (summaryLines.length > 0 && visualWidth(joined) <= contentWidth) {
      summaryLines[summaryLines.length - 1] = joined;
    } else {
      summaryLines.push(part);
    }
  }
  lines.push(...summaryLines.flatMap((line) => wrap(type.hint(line))));

  const axisW = visualWidth(String(high));
  const gutter = ' '.repeat(axisW + 3);
  const perChunk = Math.max(1, Math.floor((contentWidth - gutter.length + 1) / DENSITY_COL));
  for (let start = 0; start < slots.length; start += perChunk) {
    const chunk = slots.slice(start, start + perChunk);
    const style = (index: number): ((value: string) => string) =>
      start + index === current ? type.active : type.body;
    lines.push('');
    for (let row = DENSITY_HEIGHT - 1; row >= 0; row -= 1) {
      const top = row === DENSITY_HEIGHT - 1;
      const axis = `${(top ? String(high) : '').padStart(axisW)} ${top ? pickIcon('┤', '+') : glyph.bar()}`;
      const bars = chunk.map((value, index) => {
        const eighths =
          value === 0 ? 0 : Math.max(1, Math.round((value / high) * DENSITY_HEIGHT * 8));
        return style(index)(barGlyph(eighths - row * 8).repeat(DENSITY_COL - 1));
      });
      lines.push(`${indent}${type.hint(axis)} ${bars.join(' ')}`);
    }
    lines.push(
      `${indent}${type.hint(`${'0'.padStart(axisW)} ${pickIcon('└', '+')}${glyph.rule().repeat(chunk.length * DENSITY_COL)}`)}`,
    );
    const numbers = chunk.map((_, index) => {
      const label = String(firstWeek + start + index).padStart(DENSITY_COL - 1);
      return start + index === current ? type.active(label) : type.hint(label);
    });
    lines.push(`${indent}${gutter}${numbers.join(' ')}`);
    const room = contentWidth - gutter.length;
    lines.push(
      `${indent}${gutter}${type.hint(densityMonthText(weekOneMonday, firstWeek + start, chunk.length, lang, room))}`,
    );
    if (current >= start && current < start + chunk.length) {
      const marker = densityMarkerLines(
        current - start,
        room,
        pickIcon('↑', '^'),
        trans.termDensityThisWeek,
      );
      lines.push(...marker.map((line) => `${indent}${gutter}${type.hint(line)}`));
    }
  }
  return lines.join('\n');
}
