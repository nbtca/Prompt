import { startConfirmation } from '../../core/motion.js';
import type { Calendar, CalendarEvent } from '@nbtca/nbtcal';
import type { AppContext, View, ViewStatus, ViewIntent } from '../view.js';
import type { SearchSources } from '../search.js';
import type { AmbientSpec } from '../ambient.js';
import { eventIcon, eventKind } from '../../features/event-art.js';
import { STAR_COLORS, type EventStar } from '../../art/star-map.js';
import chalk from 'chalk';
import { eventIconDefault } from '../../art/bitmaps.js';
import { captureFooterHint, passiveFooterHint } from '../chrome.js';
import { ListField, computeMaxVisible } from '../fields/list-field.js';
import { TextField } from '../fields/text-field.js';
import { hubShowsHeatmap, renderEvents, type EventsViewState } from './events-render.js';
import { setVimKeysActive } from '../../core/vim-keys.js';
import { glyph } from '../../core/theme.js';
import { pickIcon } from '../../core/icons.js';
import { padEndV, visualWidth } from '../../core/text.js';
import type { MenuOption } from '../../core/components/menu.js';
import { fmt, t } from '../../i18n/index.js';
import { launchBrowserUrl } from '../../features/links.js';
import { URLS } from '../../config/data.js';
import {
  eventTimeRange,
  eventWhen,
  exportEventIcs,
  loadCalendarOrCache,
  peekCalendar,
  recurringMark,
  toDisplayEvent,
  yearHeatmap,
  calendarCheckedAt,
} from '../../features/calendar.js';
import { heatmapRange, shiftHeatmapDay } from '../../features/calendar-heatmap.js';
import {
  currentEvents,
  hasEnded,
  monthRange,
  pastEvents,
  searchEvents,
  weekRange,
} from '../../features/calendar-query.js';

let state: EventsViewState = { mode: 'loading' };
let calendar: Calendar | null = null;
let stale = false;
let staleSince: Date | undefined;
let currentList: CalendarEvent[] = [];
let listState: EventsViewState | undefined;
let hubField: ListField | undefined;
let hubValues: string[] = [];
let hubHeatmapInline = false;

function backLabel(): string {
  return t().common.back;
}

function buildHubField(selected: string | undefined, heatmapInline: boolean): ListField {
  const trans = t();
  const options = [
    { value: 'upcoming', label: trans.calendar.next30Days },
    { value: 'week', label: trans.calendar.thisWeek },
    { value: 'month', label: trans.calendar.thisMonth },
    { value: 'search', label: trans.calendar.search },
    { value: 'past', label: trans.calendar.pastEvents },
    {
      value: 'heatmap',
      label: heatmapInline ? trans.calendar.heatmap.inspect : trans.calendar.heatmap.title,
    },
    { value: 'subscribe', label: trans.calendar.subscribe, hint: URLS.calendarSubscribe },
  ];
  hubValues = options.map((option) => option.value);
  hubHeatmapInline = heatmapInline;
  const initialIndex = Math.max(0, selected === undefined ? 0 : hubValues.indexOf(selected));
  return new ListField({ title: trans.calendar.browse, options, initialIndex });
}

async function subscribe(ctx: AppContext): Promise<void> {
  const trans = t().calendar;
  const opened = await launchBrowserUrl(URLS.calendarSubscribe);
  if (state.mode !== 'hub') return;
  state = {
    ...state,
    statusMessage: fmt(opened ? trans.subscribeOpened : trans.subscribeManual, {
      url: URLS.calendarSubscribe,
    }),
  };
  if (opened) state.statusAt = startConfirmation();
  else delete state.statusAt;
  ctx.rerender();
}

function selectedHubValue(): string | undefined {
  return hubField ? hubValues[hubField.selectedIndex] : undefined;
}

function syncHubField(bodyRows: number): void {
  if (state.mode !== 'hub') return;
  const heatmapInline = hubShowsHeatmap(bodyRows, state.heatmapBuckets);
  if (hubHeatmapInline === heatmapInline) return;
  hubField = buildHubField(selectedHubValue(), heatmapInline);
  state = { ...state, hubField };
}

function showList(
  ctx: AppContext,
  title: string,
  events: CalendarEvent[],
  emptyMessage: string,
  isEnded: (event: CalendarEvent) => boolean = () => false,
): void {
  const trans = t();
  const dot = glyph.sep();
  const display = events.map(toDisplayEvent);
  const whenWidth = Math.max(0, ...display.map((event) => visualWidth(eventWhen(event))));
  const options: MenuOption[] = [
    ...display.map((event, index) => {
      const raw = events[index];
      const ended = raw !== undefined && isEnded(raw);
      return {
        value: String(index),
        label: `${padEndV(eventWhen(event), whenWidth)}  ${event.title}${recurringMark(event)}`,
        hint: ended ? `${trans.calendar.endedLabel} ${dot} ${event.location}` : event.location,
        hintColumn: true,
        dim: ended,
      };
    }),
    { value: '__back__', label: backLabel() },
  ];
  currentList = events;
  const maxVisible = computeMaxVisible(ctx.bodyRows);
  state =
    events.length > 0
      ? { mode: 'list', listField: new ListField({ title, options, maxVisible }) }
      : {
          mode: 'list',
          listTitle: title,
          listNotice: emptyMessage,
          listField: new ListField({ options, maxVisible }),
        };
}

const RECENT_EVENTS_CAP = 5;

function eventsOnDay(date: string): CalendarEvent[] {
  if (!calendar) return [];
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return calendar.inRange(new Date(year, month - 1, day), new Date(year, month - 1, day + 1));
}

function selectHeatmapDay(date: string): void {
  state = {
    ...state,
    heatmapCursor: date,
    heatmapDay: eventsOnDay(date).map(toDisplayEvent),
  };
}

const HEATMAP_STEPS: Record<string, number> = {
  '\x1b[A': -1,
  '\x1b[B': 1,
  '\x1b[D': -7,
  '\x1b[C': 7,
};

function moveHeatmapCursor(key: string, cols: number): void {
  const step = HEATMAP_STEPS[key];
  const now = new Date();
  const { start, end } = heatmapRange(now, cols);
  const current = state.heatmapCursor ?? end;
  if (step === undefined) return;
  const next = shiftHeatmapDay(current, step);
  selectHeatmapDay(next < start ? start : next > end ? end : next);
}

const YEAR_MS = 365 * 86_400_000;

function stableSeed(text: string): number {
  let hash = 0;
  for (let index = 0; index < text.length; index++) {
    hash = (Math.imul(hash, 31) + text.charCodeAt(index)) | 0;
  }
  return Math.abs(hash);
}

function eventStars(cal: Calendar, now: Date): EventStar[] {
  return cal.inRange(new Date(now.getTime() - YEAR_MS), now).map((event) => ({
    at: event.start.getTime(),
    kind: eventKind(event.title ?? '', event.description ?? ''),
    seed: stableSeed(`${event.uid}@${event.start.toISOString()}`),
  }));
}

function starLegend(stars: readonly EventStar[]): string {
  const trans = t().calendar.stars;
  const kinds = (Object.keys(STAR_COLORS) as EventStar['kind'][]).filter((kind) =>
    stars.some((star) => star.kind === kind),
  );
  const keys = kinds.map((kind) => `${chalk.hex(STAR_COLORS[kind])(glyph.dot())} ${trans[kind]}`);
  return [trans.title, ...keys].join('  ');
}

function goToHub(): void {
  const now = new Date();
  const upcoming = calendar ? currentEvents(calendar, now) : [];
  const nextEvent = upcoming.find((event) => event.start >= now);
  hubField = buildHubField(selectedHubValue(), hubHeatmapInline);
  state = {
    mode: 'hub',
    hubField,
    ...(nextEvent === undefined ? {} : { nextEvent: toDisplayEvent(nextEvent) }),
    heatmapBuckets: calendar ? yearHeatmap(calendar, now) : [],
    recentEvents: upcoming.slice(0, RECENT_EVENTS_CAP).map(toDisplayEvent),
    stars: calendar ? eventStars(calendar, now) : [],
  };
}

function showDetail(raw: CalendarEvent): void {
  const trans = t();
  listState = state;
  const e = toDisplayEvent(raw);
  const dot = glyph.sep();
  state = {
    mode: 'detail',
    detailTitle: e.title,
    detailMeta: `${eventTimeRange(raw)}  ${dot}  ${e.location}${raw.recurring ? `  ${dot}  ${trans.calendar.recurringLabel}` : ''}`,
    detailDescription: e.description,
    detailEvent: raw,
    detailField: new ListField({
      title: '',
      options: [
        { value: 'export', label: trans.calendar.exportIcs },
        { value: '__back__', label: backLabel() },
      ],
    }),
  };
}

export const eventsView = {
  id: 'events',
  title: t().menu.events,

  async load(ctx: AppContext): Promise<void> {
    if (ctx.signal?.aborted) return;
    hubField = undefined;
    hubValues = [];
    const saved = peekCalendar();
    if (saved) {
      calendar = saved;
      stale = false;
      staleSince = undefined;
      goToHub();
    } else {
      state = { mode: 'loading' };
    }
    ctx.rerender();
    try {
      const loaded = await loadCalendarOrCache(ctx.signal);
      if (ctx.signal?.aborted) return;
      calendar = loaded.calendar;
      stale = loaded.stale;
      staleSince = stale ? calendarCheckedAt() : undefined;
      if (state.mode === 'loading' || (state.mode === 'hub' && calendar !== saved)) goToHub();
    } catch {
      if (ctx.signal?.aborted) return;
      state = {
        mode: 'error',
        errorMessage: t().calendar.offlineError,
        errorField: new ListField({
          options: [{ value: 'retry', label: t().calendar.retry }],
        }),
      };
    }
    if (!ctx.signal?.aborted) ctx.rerender();
  },

  render(ctx: AppContext): string[] {
    state.listField?.setMaxVisible(computeMaxVisible(ctx.bodyRows));
    syncHubField(ctx.bodyRows);
    return renderEvents(
      stale ? { ...state, stale, ...(staleSince ? { staleSince } : {}) } : state,
      new Date(),
      ctx.bodyRows,
      ctx.size.cols,
    );
  },

  ambient(): AmbientSpec | undefined {
    if (state.mode !== 'hub') return undefined;
    const next = state.nextEvent;
    const icon = next ? eventIcon(next.title, next.description) : eventIconDefault;
    const stars = state.stars ?? [];
    return stars.length > 0
      ? { kind: 'stars', stars, icon, legend: starLegend(stars) }
      : { kind: 'icon', icon };
  },

  isBusy(): boolean {
    return eventsView.isLoading();
  },

  page(): string {
    return state.mode;
  },

  isLoading(): boolean {
    return state.mode === 'loading';
  },

  status(): ViewStatus | undefined {
    if (state.mode === 'loading') return { kind: 'loading' };
    if (!calendar) return undefined;
    const at = calendarCheckedAt();
    if (stale) return at ? { kind: 'offline', since: at } : { kind: 'offline' };
    return at ? { kind: 'fresh', at } : undefined;
  },

  searchSource(): Partial<SearchSources> {
    const source = calendar ?? peekCalendar();
    return source ? { calendar: source } : {};
  },

  enter(intent: ViewIntent): boolean {
    if (intent.kind !== 'event' || !calendar || state.mode === 'loading') return false;
    const at = new Date(intent.start);
    const match = calendar
      .inRange(new Date(intent.start - 1), new Date(intent.start + 1))
      .find((event) => event.uid === intent.uid && event.start.getTime() === at.getTime());
    if (!match) return false;
    if (state.mode !== 'hub') goToHub();
    showDetail(match);
    return true;
  },

  shortcuts(): readonly { key: string; label: string }[] {
    const trans = t();
    if (state.mode === 'heatmap') {
      return [
        { key: pickIcon('↑↓ ←→', 'arrows'), label: trans.calendar.helpHeatmapMove },
        { key: pickIcon('⏎', 'Enter'), label: trans.calendar.helpHeatmapOpen },
      ];
    }
    if (state.mode === 'detail')
      return [{ key: pickIcon('⏎', 'Enter'), label: trans.calendar.exportIcs }];
    return [];
  },

  capturesInput(): boolean {
    return state.mode === 'search';
  },

  capturesPageKeys(): boolean {
    return (
      state.mode === 'hub' ||
      state.mode === 'list' ||
      state.mode === 'detail' ||
      state.mode === 'error'
    );
  },

  footerHint(tabCount: number, cols = Number.POSITIVE_INFINITY): string | undefined {
    if (state.mode === 'search') return captureFooterHint(cols);
    const passive = state.mode === 'loading';
    return passive ? passiveFooterHint(tabCount, cols) : undefined;
  },

  handleBack(): boolean {
    if (state.mode === 'detail' && listState) {
      state = listState;
      return true;
    }
    if (
      state.mode === 'list' ||
      state.mode === 'detail' ||
      state.mode === 'search' ||
      state.mode === 'heatmap'
    ) {
      if (state.mode === 'search') setVimKeysActive(true);
      goToHub();
      return true;
    }
    return false;
  },

  handleKey(key: string, ctx: AppContext): void {
    if (state.mode === 'error') {
      if (state.errorField?.handleKey(key).selected === 'retry') void eventsView.load(ctx);
      return;
    }
    if (!calendar) return;
    switch (state.mode) {
      case 'hub': {
        const result = state.hubField?.handleKey(key);
        if (!result?.selected) return;
        const now = new Date();
        const trans = t();
        if (result.selected === 'upcoming') {
          showList(
            ctx,
            trans.calendar.next30Days,
            currentEvents(calendar, now),
            trans.calendar.noEvents,
          );
          return;
        }
        if (result.selected === 'week' || result.selected === 'month') {
          const r = result.selected === 'week' ? weekRange(now) : monthRange(now);
          const title =
            result.selected === 'week' ? trans.calendar.thisWeek : trans.calendar.thisMonth;
          showList(
            ctx,
            title,
            calendar.inRange(r.start, r.end),
            trans.calendar.noEventsInRange,
            (event) => hasEnded(event, now),
          );
          return;
        }
        if (result.selected === 'past') {
          showList(
            ctx,
            trans.calendar.pastEvents,
            pastEvents(calendar, now),
            trans.calendar.noPastEvents,
          );
          return;
        }
        if (result.selected === 'subscribe') {
          void subscribe(ctx);
          return;
        }
        if (result.selected === 'heatmap') {
          state = { ...state, mode: 'heatmap' };
          selectHeatmapDay(heatmapRange(now, ctx.size.cols).end);
          return;
        }
        if (result.selected === 'search') {
          setVimKeysActive(false);
          state = {
            mode: 'search',
            searchField: new TextField({
              message: t().calendar.searchPrompt,
              placeholder: t().calendar.searchPlaceholder,
              allowEmpty: true,
            }),
          };
        }
        return;
      }
      case 'heatmap': {
        if (key === '\r' && state.heatmapCursor !== undefined) {
          const date = state.heatmapCursor;
          const events = eventsOnDay(date);
          if (events.length > 0) showList(ctx, date, events, t().calendar.noEvents);
          return;
        }
        moveHeatmapCursor(key, ctx.size.cols);
        return;
      }
      case 'list': {
        const result = state.listField?.handleKey(key);
        if (!result?.selected) return;
        if (result.selected === '__back__') {
          goToHub();
          return;
        }
        const raw = currentList[Number.parseInt(result.selected, 10)];
        if (raw) showDetail(raw);
        return;
      }
      case 'detail': {
        const result = state.detailField?.handleKey(key);
        if (!result?.selected) return;
        if (result.selected === '__back__') {
          eventsView.handleBack();
          return;
        }
        if (result.selected === 'export' && state.detailEvent) {
          const res = exportEventIcs(state.detailEvent);
          state = {
            ...state,
            statusMessage: res.ok
              ? `${t().calendar.exportSuccess}: ${res.path}`
              : `${t().calendar.exportError}: ${res.error ?? ''}`,
          };
          if (res.ok) state.statusAt = startConfirmation();
          else delete state.statusAt;
        }
        return;
      }
      case 'search': {
        const result = state.searchField?.handleKey(key);
        if (result?.cancelled) {
          setVimKeysActive(true);
          goToHub();
          return;
        }
        if (result?.submitted !== undefined) {
          setVimKeysActive(true);
          const query = result.submitted.trim();
          if (!query) {
            goToHub();
            return;
          }
          const now = new Date();
          const { upcoming, past } = searchEvents(calendar, query, now);
          const trans = t();
          showList(
            ctx,
            fmt(trans.calendar.searchResultsTitle, {
              query,
              count: upcoming.length + past.length,
              sep: glyph.sep(),
            }),
            [...upcoming, ...past],
            fmt(trans.calendar.searchNoResultsFor, { query }),
            (event) => hasEnded(event, now),
          );
        }
        return;
      }
      case 'loading':
        return;
    }
  },
} satisfies View;
