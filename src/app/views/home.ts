import { bodyWidth, c, type, space, glyph } from '../../core/theme.js';
import { occasion } from '../../art/almanac.js';
import { isOwlHour } from '../../art/scene.js';
import { FOUNDED } from '../../config/data.js';
import { t, fmt, getCurrentLanguage } from '../../i18n/index.js';
import { pickIcon } from '../../core/icons.js';
import {
  padEndV,
  sanitizeTerminalLine,
  truncate,
  visualWidth,
  wrapAnsiWithIndent,
} from '../../core/text.js';
import {
  nextClassLine,
  peekSchedule,
  isRestDay,
  type CachedSchedule,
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
import { formatClassCountdown } from '../../features/schedule-render.js';
import type { View, AppContext, ViewStatus } from '../view.js';
import type { AmbientSpec } from '../ambient.js';
import { offlineNotice, passiveFooterHint } from '../chrome.js';
import { campusDateTime, campusIsoDate } from '@nbtca/nbtcal/timetable';
import { addLocalDays, isoDayDifference } from '../../core/calendar-day.js';
import { currentAcademicWindow } from '@nbtca/nbtcal';
import { countdownParts, currentEvents, isCountdownUrgent } from '../../features/calendar-query.js';
import { campusClock, todayAgenda, type AgendaItem } from '../../features/today.js';
import { emptyStateLines, loadingStateLines } from '../../core/components/empty-state.js';
import type { Calendar } from '@nbtca/nbtcal';
import { recapYear, termRecap, yearRecapSeason } from '../../features/term-recap.js';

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
  /** Supplies today's and tomorrow's events; `eventLines` then starts after tomorrow. */
  calendar?: Pick<Calendar, 'inRange'>;
  recapReady?: boolean;
  yearRecapReady?: number;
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
const MIN_TITLE_COLS = 12;
const MIN_EVENT_ROWS = 3;
const GREETING_MIN_ROWS = 19;

type Row = { mark: string; when: string; title: string; place: string; note: string } & {
  style: (value: string) => string;
};

/** Agenda rows with shared columns; the place, then the note, gives way when the width runs out. */
function agendaRows(rows: readonly Row[], terminalCols: number): string[] {
  const cols = bodyWidth(terminalCols);
  const column = (values: readonly string[]) => Math.max(0, ...values.map(visualWidth));
  const whenW = column(rows.map((row) => row.when));
  const titleW = column(rows.map((row) => row.title));
  const placeW = column(rows.map((row) => row.place));
  return rows.map((row) => {
    const head = `${space.indent}${row.mark} ${type.hint(padEndV(row.when, whenW))}  `;
    const place = placeW > 0 ? `   ${type.muted(padEndV(row.place, placeW))}` : '';
    const note = row.note ? `   ${row.note}` : '';
    const tail = [place + note, note, ''].find(
      (candidate) =>
        visualWidth(head) + Math.min(titleW, MIN_TITLE_COLS) + visualWidth(candidate) <= cols,
    );
    const room = Math.max(1, cols - visualWidth(head) - visualWidth(tail ?? ''));
    const title = truncate(row.title, room, pickIcon('…', '...'));
    const line = `${head}${row.style(tail ? padEndV(title, Math.min(titleW, room)) : title)}${tail ?? ''}`;
    return line.trimEnd();
  });
}

function agendaRow(item: AgendaItem, now: Date, lead: boolean, next: boolean): Row {
  const trans = t();
  const isEvent = item.kind === 'event';
  const live = !item.allDay && item.start <= now;
  const parts = countdownParts(item.start, now);
  const countdown = isCountdownUrgent(parts) ? c.warn : type.hint;
  const minutes = Math.max(1, Math.ceil((item.end.getTime() - now.getTime()) / 60_000));
  const note = live
    ? type.active(fmt(trans.timetable.minutesRemaining, { minutes }))
    : next
      ? countdown(formatClassCountdown(parts))
      : isEvent
        ? type.muted(trans.today.event)
        : '';
  const eventMark = isEvent ? c.success(pickIcon('◆', '*')) : ' ';
  return {
    mark: lead ? type.active(glyph.cursor()) : eventMark,
    when: item.allDay ? trans.today.allDay : campusClock(item.start),
    title: item.title,
    place: item.location ?? '',
    note,
    style: lead ? type.active : type.body,
  };
}

function todayRows(items: readonly AgendaItem[], now: Date): Row[] {
  const timed = items.filter((item) => !item.allDay);
  const next = timed.find((item) => item.start > now);
  const live = timed.filter((item) => item.start <= now);
  const leads = live.length > 0 ? live : [next];
  return items.map((item) => agendaRow(item, now, leads.includes(item), item === next));
}

function tomorrowOf(now: Date): Date {
  return new Date(campusDateTime(campusIsoDate(now), '00:00').getTime() + DAY_MS);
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

  let agendaHasEvents = false;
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
    const { schedule } = data;
    const occasionToday = occasion(now);
    const todayHeading = occasionToday
      ? `${trans.timetable.hubToday} ${glyph.sep()} ${trans.almanac[occasionToday.name]}`
      : trans.timetable.hubToday;
    lines.push(...panelHeading(todayHeading, cols));
    const today = todayAgenda(schedule, data.calendar, now);
    const tomorrow = todayAgenda(schedule, data.calendar, tomorrowOf(now));
    const rows = agendaRows(
      [...todayRows(today, now), ...tomorrow.map((item) => agendaRow(item, now, false, false))],
      cols,
    );
    if (today.length > 0) {
      lines.push(...rows.slice(0, today.length));
    } else {
      const empty = isRestDay(schedule, now) ? trans.timetable.noClassToday : trans.today.empty;
      lines.push(...wrappedIndentedLines(empty, cols, type.hint));
    }
    lines.push('');

    const tomorrowLines =
      tomorrow.length > 0
        ? [...panelHeading(trans.timetable.detailTomorrow, cols), ...rows.slice(today.length), '']
        : [];
    if (lines.length + tomorrowLines.length + MIN_EVENT_ROWS <= bodyRows) {
      lines.push(...tomorrowLines);
    }

    agendaHasEvents = [...today, ...tomorrow].some((item) => item.kind === 'event');
    const soon = [...today, ...tomorrow].some((item) => item.kind === 'class');
    const nextClass = soon ? '' : nextClassLine(schedule, now, cols);
    if (nextClass) {
      lines.push(...panelHeading(trans.timetable.nextClass, cols), nextClass, '');
    } else if (!soon) {
      lines.push(...wrappedIndentedLines(trans.timetable.noNextClass, cols, type.hint), '');
    }
  }

  const readyText =
    data.yearRecapReady !== undefined
      ? fmt(trans.recap.yearHomeReady, { year: data.yearRecapReady })
      : data.recapReady
        ? trans.recap.homeReady
        : undefined;
  const ready = readyText
    ? [
        '',
        ...wrappedIndentedLines(
          `${type.active(glyph.dot())} ${type.body(readyText)}`,
          cols,
          (value) => value,
        ),
      ]
    : [];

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

  if (agendaHasEvents && data.eventLines?.length === 0) {
    if (lines.at(-1) === '') lines.pop();
    return [...lines, ...ready];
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
      ? Math.max(0, Math.floor(bodyRows) - lines.length - ready.length)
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

  return [...lines, ...ready];
}

const HOME_EVENT_FETCH_CAP = 15;
const RECAP_READY_PROGRESS = 0.9;

function calendarSnapshot(
  cal: Calendar,
  withAgenda: boolean,
): Pick<HomeData, 'calendar' | 'eventLines' | 'nextEvent'> {
  const now = new Date();
  const current = currentEvents(cal, now);
  const upcoming = current.find((event) => event.start >= now);
  const agendaEnd = tomorrowOf(now).getTime() + DAY_MS;
  const listed = withAgenda
    ? current.filter((event) => event.start.getTime() >= agendaEnd)
    : current;
  return {
    ...(withAgenda ? { calendar: cal } : {}),
    eventLines: listed
      .slice(0, HOME_EVENT_FETCH_CAP)
      .map((event) => renderEventBrief(toDisplayEvent(event), now)),
    ...(upcoming ? { nextEvent: toDisplayEvent(upcoming) } : {}),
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
      : data.yearRecapReady === undefined
        ? []
        : [{ key: 'y', label: t().recap.yearShortcut }];
  },

  handleKey(key: string, ctx: AppContext): void {
    if ((key === '\r' || key === '\n') && data.schedule === null) {
      ctx.navigate('schedule', { kind: 'login' });
    } else if (key === 'y' && data.yearRecapReady !== undefined) {
      ctx.navigate('schedule', { kind: 'yearRecap' });
    }
  },

  scrollsBody(): boolean {
    return true;
  },

  async load(ctx: AppContext): Promise<void> {
    if (ctx.signal?.aborted) return;
    const schedule = peekSchedule();
    const now = new Date();
    const recap = schedule && termRecap(schedule.timetable, schedule.weekOneMonday, now);
    data = {
      loading: true,
      schedule,
      ...(recap && recap.progress >= RECAP_READY_PROGRESS ? { recapReady: true } : {}),
      ...(schedule && yearRecapSeason(now) ? { yearRecapReady: recapYear(now) } : {}),
    };
    const cached = peekCalendar();
    if (cached) data = { ...data, ...calendarSnapshot(cached, schedule !== null) };
    if (ctx.signal?.aborted) return;
    ctx.rerender();
    void loadTerm(ctx);

    try {
      const cal = await loadCalendarOrThrow(ctx.signal);
      if (ctx.signal?.aborted) return;
      data = { ...data, ...calendarSnapshot(cal, schedule !== null) };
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
