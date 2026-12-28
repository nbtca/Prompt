import type { CalendarEvent } from '@nbtca/nbtcal';
import { campusIsoDate } from '@nbtca/nbtcal/timetable';
import { emptyStateLines } from '../../core/components/empty-state.js';
import { padEndV, visualWidth, wrapAnsiWithIndent } from '../../core/text.js';
import { c, glyph, type } from '../../core/theme.js';
import { countdownParts, eventEnd, isCountdownUrgent } from '../../features/calendar-query.js';
import { eventTimeRange, recurringMark, toDisplayEvent } from '../../features/calendar.js';
import { formatClassCountdown } from '../../features/schedule-render.js';
import { campusClock } from '../../features/today.js';
import { fmt, getCurrentLanguage, t } from '../../i18n/index.js';
import { renderHub } from '../hub.js';
import { agendaRows, type AgendaRow } from '../agenda-rows.js';
import type { HubShortcut } from '../shortcut-strip.js';

const WEEKDAY_MIN_COLS = 40;
const TIME_MIN_COLS = 30;

export function eventsShortcuts(): HubShortcut[] {
  const trans = t().calendar;
  return [
    { key: 's', label: trans.search },
    { key: 'p', label: trans.pastEvents },
    { key: 'a', label: trans.heatmap.title },
    { key: 'c', label: trans.subscribe },
  ];
}

function eventDay(event: CalendarEvent, cols: number): string {
  const date = campusIsoDate(event.start).slice(5);
  if (cols < WEEKDAY_MIN_COLS) return date;
  const weekday = new Intl.DateTimeFormat(getCurrentLanguage() === 'zh' ? 'zh-CN' : 'en-US', {
    weekday: 'short',
    timeZone: 'Asia/Shanghai',
  }).format(event.start);
  return `${date} ${weekday}`;
}

/** How long until the event starts, or how much of it is left. */
function eventCountdown(event: CalendarEvent, now: Date): string {
  if (event.isAllDay && event.start <= now) return '';
  if (!event.isAllDay && event.start <= now) {
    const minutes = Math.max(1, Math.ceil((eventEnd(event).getTime() - now.getTime()) / 60_000));
    return type.active(fmt(t().timetable.minutesRemaining, { minutes }));
  }
  const parts = countdownParts(event.start, now);
  return (isCountdownUrgent(parts) ? c.warn : type.hint)(formatClassCountdown(parts));
}

function eventRows(
  events: readonly CalendarEvent[],
  selected: number,
  now: Date,
  cols: number,
  beside: boolean,
): string[] {
  const next = events.find((event) => !event.isAllDay && eventEnd(event) > now);
  const today = campusIsoDate(now);
  const dayW = Math.max(0, ...events.map((event) => visualWidth(eventDay(event, cols))));
  const rows = events.map((event, index): AgendaRow => {
    const shown = toDisplayEvent(event);
    const day = padEndV(eventDay(event, cols), dayW);
    const time = event.isAllDay ? t().today.allDay : campusClock(event.start);
    const lit = index === selected;
    const isToday = campusIsoDate(event.start) === today;
    return {
      mark: lit
        ? type.active(glyph.cursor())
        : isToday
          ? type.active(glyph.dot())
          : ' '.repeat(visualWidth(glyph.cursor())),
      when: cols < TIME_MIN_COLS ? day : `${day}  ${time}`,
      title: `${shown.title}${recurringMark(shown)}`,
      place: beside ? '' : shown.location,
      note: event === next && !beside ? eventCountdown(event, now) : '',
      style: lit ? type.active : type.body,
    };
  });
  return agendaRows(rows, cols);
}

function previewLines(event: CalendarEvent, now: Date, width: number): string[] {
  const trans = t();
  const countdown = eventCountdown(event, now);
  const shown = toDisplayEvent(event);
  const wrap = (text: string, style: (value: string) => string): string[] =>
    text.split('\n').flatMap((line) => wrapAnsiWithIndent(style(line), width, ''));
  return [
    ...wrap(shown.title, type.heading),
    ...wrap(`${eventTimeRange(event)}  ${glyph.sep()}  ${shown.location}`, type.hint),
    ...(countdown ? [countdown] : []),
    '',
    ...(shown.description.trim()
      ? wrap(shown.description.trim(), type.body)
      : wrap(trans.calendar.noDescription, type.muted)),
  ];
}

/** Lists the coming events, with the selected one previewed beside them in a wide window. */
export function renderEventsHub(
  hub: { events: readonly CalendarEvent[]; selected: number; notice: readonly string[] },
  now: Date,
  bodyRows: number,
  terminalCols: number,
): string[] {
  const trans = t().calendar;
  const { events, selected, notice } = hub;
  const event = events[selected];
  return renderHub(
    {
      notice,
      heading: trans.recentActivity,
      count: events.length,
      selected,
      rows: (cols, beside) => eventRows(events, selected, now, cols, beside),
      preview: (width) => (event ? previewLines(event, now, width) : []),
      empty: (rows) => emptyStateLines('calendar', trans.noEvents, terminalCols, rows),
      shortcuts: eventsShortcuts(),
    },
    bodyRows,
    terminalCols,
  );
}
