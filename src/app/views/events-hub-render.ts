import type { CalendarEvent } from '@nbtca/nbtcal';
import { campusIsoDate } from '@nbtca/nbtcal/timetable';
import { emptyStateLines } from '../../core/components/empty-state.js';
import { pickIcon } from '../../core/icons.js';
import { padEndV, visualWidth, wrapAnsiWithIndent } from '../../core/text.js';
import { bodyWidth, c, glyph, space, type } from '../../core/theme.js';
import { countdownParts, eventEnd, isCountdownUrgent } from '../../features/calendar-query.js';
import { eventTimeRange, recurringMark, toDisplayEvent } from '../../features/calendar.js';
import { formatClassCountdown } from '../../features/schedule-render.js';
import { campusClock } from '../../features/today.js';
import { fmt, getCurrentLanguage, t } from '../../i18n/index.js';
import { agendaRows, type AgendaRow } from '../agenda-rows.js';
import { renderShortcutLines, type HubShortcut } from '../shortcut-strip.js';

const SPLIT_MIN_COLS = 100;
const PANE_GAP = 3;
const PREVIEW_ROWS = 14;
/** Rows left under the panes in a tall window for the year's star map. */
const PICTURE_ROWS = 12;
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

/** The rows around the cursor that fit, with a last line counting the ones above and below. */
function windowed(rows: readonly string[], selected: number, height: number): string[] {
  if (rows.length <= height) return [...rows];
  const visible = Math.max(1, height - 1);
  const start = Math.max(0, Math.min(selected - Math.floor(visible / 2), rows.length - visible));
  const shown = rows.slice(start, start + visible);
  if (height < 2) return shown;
  const trans = t().common;
  const below = rows.length - start - visible;
  const counts = [
    ...(start > 0 ? [fmt(trans.moreAbove, { count: start })] : []),
    ...(below > 0 ? [fmt(trans.moreBelow, { count: below })] : []),
  ];
  const lead = space.indent + ' '.repeat(visualWidth(glyph.cursor()) + 1);
  return [...shown, lead + type.hint(counts.join(`  ${glyph.sep()}  `))];
}

function previewLines(event: CalendarEvent, now: Date, width: number, height: number): string[] {
  const trans = t();
  const countdown = eventCountdown(event, now);
  const shown = toDisplayEvent(event);
  const wrap = (text: string, style: (value: string) => string): string[] =>
    text.split('\n').flatMap((line) => wrapAnsiWithIndent(style(line), width, ''));
  const lines = [
    ...wrap(shown.title, type.heading),
    ...wrap(`${eventTimeRange(event)}  ${glyph.sep()}  ${shown.location}`, type.hint),
    ...(countdown ? [countdown] : []),
    '',
    ...(shown.description.trim()
      ? wrap(shown.description.trim(), type.body)
      : wrap(trans.calendar.noDescription, type.muted)),
  ];
  if (lines.length <= height) return lines;
  const more = `${pickIcon('…', '...')}  ${glyph.enter()} ${trans.menu.hintOpen}`;
  return [...lines.slice(0, Math.max(0, height - 1)), type.hint(more)];
}

/** Lists the coming events, with the selected one previewed beside them in a wide window. */
export function renderEventsHub(
  hub: { events: readonly CalendarEvent[]; selected: number; notice: readonly string[] },
  now: Date,
  bodyRows: number,
  terminalCols: number,
): string[] {
  const trans = t().calendar;
  const cols = bodyWidth(terminalCols);
  const { events, selected, notice } = hub;
  const room = Number.isFinite(bodyRows) ? Math.max(1, Math.floor(bodyRows)) : 100;
  const heading = [
    ...wrapAnsiWithIndent(type.heading(trans.recentActivity), terminalCols, space.indent),
    '',
  ];
  const full = renderShortcutLines(eventsShortcuts(), terminalCols);
  const compact = renderShortcutLines(eventsShortcuts(), terminalCols, true);
  const least = Math.min(3, Math.max(1, events.length));
  // The list keeps at least three rows; the heading, then the labels of the actions give way.
  const layouts = [
    { top: [...notice, ...heading], strip: ['', ...full] },
    { top: [...notice, ...heading], strip: ['', ...compact] },
    { top: [...notice], strip: ['', ...compact] },
    { top: [], strip: compact },
    { top: [], strip: [] },
  ];
  const { top, strip } = layouts.find(
    (layout) =>
      layout.top.length + layout.strip.length + least <= room &&
      layout.strip.every((line) => visualWidth(line) <= terminalCols),
  ) ?? { top: [], strip: [] };
  const free = Math.max(1, room - top.length - strip.length);

  if (events.length === 0) {
    const above = top.length > 0 ? notice : [];
    return [...above, ...emptyStateLines('calendar', trans.noEvents, terminalCols, free), ...strip];
  }

  const event = events[selected];
  if (terminalCols < SPLIT_MIN_COLS || !event) {
    return [
      ...top,
      ...windowed(eventRows(events, selected, now, cols, false), selected, free),
      ...strip,
    ];
  }

  const half = Math.floor(cols / 2);
  const listed = eventRows(events, selected, now, half, true);
  const height = Math.min(
    free,
    Math.max(PREVIEW_ROWS, Math.min(listed.length, free - PICTURE_ROWS)),
  );
  const list = windowed(listed, selected, height);
  const listWidth = Math.max(...listed.map(visualWidth), ...list.map(visualWidth));
  const bar = type.muted(glyph.bar());
  const previewWidth = cols - listWidth - PANE_GAP * 2 - visualWidth(glyph.bar());
  const preview = previewLines(event, now, previewWidth, height);
  const gap = ' '.repeat(PANE_GAP);
  const panes = Array.from(
    { length: height },
    (_, index) =>
      `${padEndV(list[index] ?? '', listWidth)}${gap}${bar}${gap}${preview[index] ?? ''}`,
  );
  return [...top, ...panes, ...strip];
}
