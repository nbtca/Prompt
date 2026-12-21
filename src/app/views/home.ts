import { c, type, space, glyph } from '../../core/theme.js';
import { occasion } from '../../art/almanac.js';
import { isOwlHour } from '../../art/scene.js';
import { FOUNDED } from '../../config/data.js';
import { t, fmt, getCurrentLanguage } from '../../i18n/index.js';
import { pickIcon } from '../../core/icons.js';
import { padEndV, sanitizeTerminalLine, visualWidth, wrapAnsiWithIndent } from '../../core/text.js';
import {
  nextClassLine,
  peekSchedule,
  todayLines,
  isRestDay,
  weekAheadInfo,
  type CachedSchedule,
  type WeekAheadInfo,
} from '../../features/schedule-view.js';
import {
  loadCalendarOrThrow,
  loadSchoolCalendarOrCache,
  peekCalendar,
  toDisplayEvent,
  renderEventBrief,
  renderCountdownBanner,
  type Event,
  calendarCheckedAt,
} from '../../features/calendar.js';
import { weekdayShortLabel } from '../../features/schedule-render.js';
import type { View, AppContext, ViewStatus } from '../view.js';
import type { AmbientSpec } from '../ambient.js';
import { offlineNotice, passiveFooterHint } from '../chrome.js';
import { campusDateTime, campusIsoDate } from '@nbtca/nbtcal/timetable';
import {
  addLocalDays,
  isoDayDifference,
  localDayDifference,
  parseLocalDate,
} from '../../core/calendar-day.js';
import { currentAcademicWindow } from '@nbtca/nbtcal';
import { currentEvents } from '../../features/calendar-query.js';
import { emptyStateLines, loadingStateLines } from '../../core/components/empty-state.js';
import type { Calendar } from '@nbtca/nbtcal';
import { recapYear, termRecap, yearRecapSeason } from '../../features/term-recap.js';
import { animateFor, easeOut } from '../../core/motion.js';
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export interface HomeData {
  loading?: boolean;
  /** Where the term stands, from the cached school calendar. */
  term?: { week: number } | { breakTitle: string };
  nextBreak?: { title: string; days: number };
  schedule?: CachedSchedule | null;
  eventLines?: string[];
  nextEvent?: Event;
  eventsLoadFailed?: boolean;
  eventsCheckedAt?: Date;
  weekAhead?: { classDays: boolean[]; eventDays?: boolean[] };
  recapReady?: boolean;
  yearRecapReady?: number;
  shownAt?: number;
}

function wrappedIndentedLines(
  label: string,
  cols: number,
  style: (value: string) => string,
): string[] {
  return wrapAnsiWithIndent(style(label), cols, space.indent);
}

function panelHeading(label: string, cols: number): string[] {
  return wrappedIndentedLines(label, cols, type.heading);
}

function wrappedRenderedLines(line: string, cols: number): string[] {
  const content = line.startsWith(space.indent) ? line.slice(space.indent.length) : line;
  return wrappedIndentedLines(content, cols, (value) => value);
}

const DAY_MS = 86_400_000;
const DAY_PROGRESS_WIDTH = 20;
const GREETING_MIN_ROWS = 20;
const BAR_GROW_MS = 480;

function renderDayProgress(now: Date, cols: number, grown = 1): string {
  const midnight = campusDateTime(campusIsoDate(now), '00:00');
  const fraction = Math.min(1, Math.max(0, (now.getTime() - midnight.getTime()) / DAY_MS));
  const pct = Math.round(fraction * 100);
  const percentage = `${pct}%`;
  const width = Number.isFinite(cols) ? Math.max(1, Math.floor(cols)) : Number.POSITIVE_INFINITY;
  const indent =
    visualWidth(space.indent) + 2 + visualWidth(percentage) + 1 <= width ? space.indent : '';
  const gap =
    visualWidth(indent) + 2 + visualWidth(percentage) + 1 <= width
      ? '  '
      : visualWidth(indent) + 1 + visualWidth(percentage) + 1 <= width
        ? ' '
        : '';
  const barWidth = Math.max(
    0,
    Math.min(
      DAY_PROGRESS_WIDTH,
      width - visualWidth(indent) - visualWidth(gap) - visualWidth(percentage),
    ),
  );
  const filled = Math.round(fraction * grown * barWidth);
  const filledChar = glyph.barFilled();
  const emptyChar = glyph.barEmpty();
  const bar = filledChar.repeat(filled) + emptyChar.repeat(barWidth - filled);
  return `${indent}${type.body(bar)}${gap}${type.hint(percentage)}`;
}

function renderWeekAheadGrid(
  classDays: readonly boolean[],
  eventDays: readonly boolean[] | undefined,
  cols: number,
): string {
  const trans = t();
  // A lower bar leaves a gap above, so a busy class cell and the event cell below it stay apart.
  const hasClassChar = pickIcon('▆▆', '##');
  const freeChar = pickIcon('··', '..');
  const unknownChar = '??';
  const busyClass = (text: string) => c.brand(text);
  const busyEvent = (text: string) => c.success(text);

  const rowLabelW =
    Math.max(visualWidth(trans.timetable.weekAheadClasses), visualWidth(trans.menu.events)) + 1;

  const days = WEEKDAYS;
  const labels = days.map(weekdayShortLabel);
  const cellWidth = Math.max(2, ...labels.map(visualWidth));
  const width = Number.isFinite(cols) ? Math.max(1, Math.floor(cols)) : Number.POSITIVE_INFINITY;
  const gap =
    visualWidth(space.indent) + rowLabelW + days.length * cellWidth + (days.length - 1) * 2 <= width
      ? '  '
      : ' ';
  const classCell = (wd: number): string =>
    classDays[wd - 1] ? busyClass(hasClassChar) : type.muted(freeChar);
  const eventCell = (wd: number): string =>
    eventDays
      ? eventDays[wd - 1]
        ? busyEvent(hasClassChar)
        : type.muted(freeChar)
      : type.muted(unknownChar);
  const legendText =
    `${busyClass(hasClassChar)} ${trans.timetable.weekAheadClasses}  ${busyEvent(hasClassChar)} ${trans.menu.events}  ${type.muted(freeChar)} ${trans.timetable.weekAheadFree}` +
    (eventDays ? '' : `  ${type.muted(unknownChar)} ${trans.timetable.weekAheadUnknown}`);
  const dayLabels = labels.map((label) => type.hint(padEndV(label, cellWidth))).join(gap);
  const headerLine = `${space.indent}${padEndV('', rowLabelW)}${dayLabels}`;

  const classCells = days.map((wd) => padEndV(classCell(wd), cellWidth)).join(gap);
  const classLine = `${space.indent}${type.hint(padEndV(trans.timetable.weekAheadClasses, rowLabelW))}${classCells}`;

  const eventCells = days.map((wd) => padEndV(eventCell(wd), cellWidth)).join(gap);
  const eventLine = `${space.indent}${type.hint(padEndV(trans.menu.events, rowLabelW))}${eventCells}`;

  const legend = wrappedIndentedLines(legendText, cols, type.hint);

  const grid = [headerLine, classLine, eventLine];
  if (grid.every((line) => visualWidth(line) <= width)) return [...grid, ...legend].join('\n');

  const compactHeading = wrappedIndentedLines(
    `${trans.timetable.weekAheadClasses} / ${trans.menu.events}`,
    cols,
    type.hint,
  );
  const compactDays = days.flatMap((wd) => {
    const row = `${type.hint(weekdayShortLabel(wd))}  ${classCell(wd)}  ${eventCell(wd)}`;
    return wrappedIndentedLines(row, cols, (value) => value);
  });
  const compactLegend = wrappedIndentedLines(legendText, cols, type.hint);
  return [...compactHeading, ...compactDays, ...compactLegend].join('\n');
}

/** One quiet line: the date, the teaching week, and the next break. */
export function homeStatusLine(data: HomeData, now: Date): string {
  const trans = t();
  const date = new Intl.DateTimeFormat(getCurrentLanguage() === 'zh' ? 'zh-CN' : 'en-US', {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    timeZone: 'Asia/Shanghai',
  }).format(now);
  const term = data.term;
  const parts = [
    date,
    term && 'week' in term
      ? fmt(trans.timetable.homeStatusTerm, { week: term.week })
      : term
        ? sanitizeTerminalLine(term.breakTitle)
        : undefined,
    data.nextBreak
      ? fmt(trans.timetable.homeStatusBreak, {
          title: sanitizeTerminalLine(data.nextBreak.title),
          days: data.nextBreak.days,
        })
      : undefined,
  ].filter((part) => part !== undefined);
  return parts.join(` ${glyph.sep()} `);
}

export function renderHome(data: HomeData, now: Date, bodyRows = 100, cols = 80): string[] {
  const trans = t();
  const eventsStale = data.eventsLoadFailed === true && (data.eventLines?.length ?? 0) > 0;
  const lines: string[] = eventsStale ? offlineNotice(cols, data.eventsCheckedAt) : [];
  if (bodyRows >= GREETING_MIN_ROWS) {
    lines.push(...wrappedIndentedLines(homeStatusLine(data, now), cols, type.muted), '');
  }
  const roomy = bodyRows >= GREETING_MIN_ROWS;
  const greetings = [
    roomy && isOwlHour(now) ? trans.greeting.lateNight : undefined,
    roomy && now.getMonth() + 1 === FOUNDED.month
      ? fmt(trans.greeting.anniversary, { years: now.getFullYear() - FOUNDED.year })
      : undefined,
  ].filter((line) => line !== undefined);
  for (const greeting of greetings) {
    const line = `${type.active(glyph.dot())} ${type.body(greeting)}`;
    lines.push(...wrappedIndentedLines(line, cols, (value) => value));
  }
  if (greetings.length > 0) lines.push('');

  if (data.schedule === null) {
    lines.push(...panelHeading(trans.timetable.menuTitle, cols));
    lines.push(
      ...wrappedIndentedLines(
        cols < 40 || bodyRows < 10
          ? trans.timetable.homeLoginKeyCompact
          : trans.timetable.homeLoginKey,
        cols,
        type.hint,
      ),
    );
    lines.push('');
  } else if (data.schedule) {
    const next = nextClassLine(data.schedule, now, cols);
    lines.push(...panelHeading(trans.timetable.nextClass, cols));
    lines.push(
      ...(next ? [next] : wrappedIndentedLines(trans.timetable.noNextClass, cols, type.hint)),
    );
    lines.push('');

    const today = occasion(now);
    const todayHeading = today
      ? `${trans.timetable.hubToday} ${glyph.sep()} ${trans.almanac[today.name]}`
      : trans.timetable.hubToday;
    lines.push(...panelHeading(todayHeading, cols));
    lines.push(renderDayProgress(now, cols, easeOut(data.shownAt, BAR_GROW_MS, now.getTime())));
    lines.push(...todayLines(data.schedule, now, cols));
    lines.push('');
  }

  const readyText =
    data.yearRecapReady !== undefined
      ? fmt(trans.recap.yearHomeReady, { year: data.yearRecapReady })
      : data.recapReady
        ? trans.recap.homeReady
        : undefined;
  if (readyText) {
    const ready = `${type.active(glyph.dot())} ${type.body(readyText)}`;
    lines.push(...wrappedIndentedLines(ready, cols, (value) => value), '');
  }

  if (data.weekAhead) {
    lines.push(...panelHeading(trans.timetable.weekOverviewTitle, cols));
    lines.push(
      ...renderWeekAheadGrid(data.weekAhead.classDays, data.weekAhead.eventDays, cols).split('\n'),
    );
    lines.push('');
  }

  const unresolvedCount = data.schedule?.timetable.unresolvedItems.length ?? 0;
  if (unresolvedCount > 0) {
    lines.push(
      ...wrappedIndentedLines(
        `${pickIcon('⚠', '!')} ${trans.timetable.hubUnresolved} ${glyph.sep()} ${unresolvedCount}`,
        cols,
        c.warn,
      ),
    );
    lines.push('');
  }

  const eventsHeading = panelHeading(trans.menu.events, cols);
  const firstEventRows = wrappedRenderedLines(data.eventLines?.[0] ?? '', cols).length;
  const banner =
    !data.schedule && data.nextEvent
      ? [...renderCountdownBanner(data.nextEvent, now, cols).split('\n'), '']
      : [];
  // Only spend rows on the countdown when the first event still fits below it
  if (
    banner.length > 0 &&
    lines.length + banner.length + eventsHeading.length + firstEventRows <= bodyRows
  ) {
    lines.push(...banner);
  }

  lines.push(...eventsHeading);
  if (data.eventLines && data.eventLines.length > 0) {
    const remaining = Number.isFinite(bodyRows)
      ? Math.max(0, Math.floor(bodyRows) - lines.length)
      : Number.POSITIVE_INFINITY;
    const rendered = data.eventLines.map((line) => wrappedRenderedLines(line, cols));
    const moreLine = (shown: number): string[] =>
      shown < rendered.length
        ? wrappedIndentedLines(
            fmt(trans.calendar.moreEvents, { count: rendered.length - shown }),
            cols,
            type.hint,
          )
        : [];
    let shown = 0;
    let used = 0;
    while (shown < rendered.length) {
      const next = rendered[shown] ?? [];
      const reserve = shown + 1 < rendered.length ? moreLine(shown + 1).length : 0;
      if (used + next.length + reserve > remaining) break;
      used += next.length;
      shown += 1;
    }
    if (shown === 0) shown = 1;
    lines.push(...rendered.slice(0, shown).flat(), ...moreLine(shown));
  } else if (data.loading) {
    lines.push(...loadingStateLines(trans.common.loading, cols, bodyRows - lines.length));
  } else if (data.eventsLoadFailed) {
    lines.push(...wrappedIndentedLines(trans.calendar.error, cols, type.hint));
  } else {
    lines.push(
      ...emptyStateLines('calendar', trans.calendar.noEvents, cols, bodyRows - lines.length),
    );
  }

  return lines;
}

const HOME_EVENT_FETCH_CAP = 15;
const RECAP_READY_PROGRESS = 0.9;

function calendarSnapshot(
  cal: Calendar,
  weekAhead: WeekAheadInfo | null,
): Pick<HomeData, 'eventLines' | 'nextEvent' | 'weekAhead'> {
  const now = new Date();
  const current = currentEvents(cal, now);
  const eventLines = current
    .slice(0, HOME_EVENT_FETCH_CAP)
    .map((event) => renderEventBrief(toDisplayEvent(event), now));
  const upcoming = current.find((event) => event.start >= now);
  const nextEvent = upcoming ? { nextEvent: toDisplayEvent(upcoming) } : {};
  if (!weekAhead) return { eventLines, ...nextEvent };
  const { weekStart } = weekAhead;
  const monday = campusDateTime(weekStart, '00:00');
  const daySet = new Set(
    cal
      .inRange(new Date(monday.getTime() - DAY_MS), new Date(monday.getTime() + 8 * DAY_MS))
      .map(
        (event) =>
          1 +
          (event.isAllDay
            ? localDayDifference(parseLocalDate(weekStart), event.start)
            : isoDayDifference(weekStart, campusIsoDate(event.start))),
      ),
  );
  return {
    eventLines,
    ...nextEvent,
    weekAhead: {
      classDays: weekAhead.classDays,
      eventDays: WEEKDAYS.map((weekday) => daySet.has(weekday)),
    },
  };
}

function termSnapshot(cal: Calendar, now: Date): Pick<HomeData, 'term' | 'nextBreak'> {
  const window = currentAcademicWindow(
    cal.inRange(addLocalDays(now, -400), addLocalDays(now, 400)),
    now,
  );
  if (!window) return {};
  if (window.status === 'onBreak') return { term: { breakTitle: window.breakTitle } };
  const today = campusIsoDate(now);
  return {
    term: { week: window.currentWeek },
    ...(window.nextBreakStart && window.nextBreakTitle
      ? {
          nextBreak: {
            title: window.nextBreakTitle,
            days: Math.max(0, isoDayDifference(today, window.nextBreakStart)),
          },
        }
      : {}),
  };
}

async function loadTerm(ctx: AppContext): Promise<void> {
  try {
    const { calendar: school } = await loadSchoolCalendarOrCache(ctx.signal);
    if (ctx.signal?.aborted) return;
    term = termSnapshot(school, new Date());
    ctx.rerender();
  } catch {
    // The status line keeps the date alone when the school calendar is unavailable.
  }
}

let data: HomeData = { loading: true };
let term: Pick<HomeData, 'term' | 'nextBreak'> = {};

export const homeView = {
  id: 'home',
  title: 'Home',

  footerHint(tabCount: number, cols = Number.POSITIVE_INFINITY, canScroll = false): string {
    const login =
      data.schedule === null ? `${glyph.enter()} ${t().timetable.homeLoginHelp}` : undefined;
    return passiveFooterHint(tabCount, cols, false, canScroll, login);
  },

  shortcuts(): readonly { key: string; label: string }[] {
    return data.schedule === null
      ? [{ key: glyph.enter(), label: t().timetable.homeLoginHelp }]
      : [];
  },

  handleKey(key: string, ctx: AppContext): void {
    if ((key === '\r' || key === '\n') && data.schedule === null) {
      ctx.navigate('schedule', { kind: 'login' });
    }
  },

  scrollsBody(): boolean {
    return true;
  },

  async load(ctx: AppContext): Promise<void> {
    if (ctx.signal?.aborted) return;
    const schedule = peekSchedule();
    const weekAhead = schedule ? weekAheadInfo(schedule) : null;
    const now = new Date();
    const recap = schedule && termRecap(schedule.timetable, schedule.weekOneMonday, now);
    data = {
      loading: true,
      shownAt: Date.now(),
      schedule,
      ...(recap && recap.progress >= RECAP_READY_PROGRESS ? { recapReady: true } : {}),
      ...(schedule && yearRecapSeason(now) ? { yearRecapReady: recapYear(now) } : {}),
      ...(weekAhead ? { weekAhead: { classDays: weekAhead.classDays } } : {}),
    };
    const cached = peekCalendar();
    if (cached) data = { ...data, ...calendarSnapshot(cached, weekAhead) };
    if (ctx.signal?.aborted) return;
    if (schedule) animateFor(BAR_GROW_MS);
    ctx.rerender();
    void loadTerm(ctx);

    try {
      const cal = await loadCalendarOrThrow(ctx.signal);
      if (ctx.signal?.aborted) return;
      data = { ...data, ...calendarSnapshot(cal, weekAhead) };
    } catch {
      if (ctx.signal?.aborted) return;
      const checkedAt = calendarCheckedAt();
      data = {
        ...data,
        eventsLoadFailed: true,
        ...(checkedAt ? { eventsCheckedAt: checkedAt } : {}),
      };
    } finally {
      if (!ctx.signal?.aborted) {
        data = { ...data, loading: false };
        ctx.rerender();
      }
    }
  },

  ambient(): AmbientSpec {
    return data.schedule && isRestDay(data.schedule)
      ? { kind: 'sky', rest: true }
      : { kind: 'sky' };
  },

  isBusy(): boolean {
    return data.loading === true;
  },

  isLoading(): boolean {
    return data.loading === true && data.eventLines === undefined;
  },

  status(): ViewStatus | undefined {
    if (data.loading === true) return { kind: 'loading' };
    if (data.eventsLoadFailed === true) {
      return data.eventsCheckedAt
        ? { kind: 'offline', since: data.eventsCheckedAt }
        : { kind: 'offline' };
    }
    const at = data.eventLines === undefined ? undefined : calendarCheckedAt();
    return at ? { kind: 'fresh', at } : undefined;
  },

  render(ctx: AppContext): string[] {
    return renderHome({ ...data, ...term }, new Date(), ctx.bodyRows, ctx.size.cols);
  },
} satisfies View;
