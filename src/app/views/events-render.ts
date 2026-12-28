import { confirmation } from '../../core/motion.js';
import type { EventStar } from '../../art/star-map.js';
import type { CalendarEvent, HeatmapBucket } from '@nbtca/nbtcal';
import { glyph, type, space } from '../../core/theme.js';
import { fmt, t } from '../../i18n/index.js';
import { type ListField, renderListFieldWithContext } from '../fields/list-field.js';
import { offlineNotice } from '../chrome.js';
import type { TextField } from '../fields/text-field.js';
import { eventWhen, type Event } from '../../features/calendar.js';
import { renderEventsHub } from './events-hub-render.js';
import { renderHeatmap } from '../../features/calendar-heatmap.js';
import { wrapAnsiWithIndent } from '../../core/text.js';
import { pictureBeside } from '../../core/components/picture.js';
import { renderBitmap } from '../../core/pixel-art.js';
import { eventIcon } from '../../features/event-art.js';
import {
  emptyStateLines,
  loadingStateLines,
  offlineContext,
} from '../../core/components/empty-state.js';

export type EventsMode = 'loading' | 'hub' | 'heatmap' | 'list' | 'detail' | 'search' | 'error';

export interface EventsViewState {
  mode: EventsMode;
  errorMessage?: string;
  errorField?: ListField;
  statusMessage?: string;
  statusAt?: number;
  stale?: boolean;
  staleSince?: Date;
  nextEvent?: Event;
  heatmapBuckets?: HeatmapBucket[];
  heatmapCursor?: string;
  heatmapDay?: Event[];
  /** The coming events the hub lists, in the order of `hubField`. */
  events?: CalendarEvent[];
  stars?: EventStar[];
  hubField?: ListField;
  listField?: ListField;
  listTitle?: string;
  listNotice?: string;
  detailField?: ListField;
  detailTitle?: string;
  detailMeta?: string;
  detailDescription?: string;
  detailEvent?: CalendarEvent;
  searchField?: TextField;
}

function wrappedIndentedLines(
  label: string,
  cols: number | undefined,
  style: (value: string) => string,
): string[] {
  return wrapAnsiWithIndent(style(label), cols ?? Number.POSITIVE_INFINITY, space.indent);
}

function heatmapLines(
  buckets: HeatmapBucket[],
  now: Date,
  cols?: number,
  cursor?: string,
): string[] {
  return renderHeatmap(buckets, now, {
    color: true,
    ...(cols === undefined ? {} : { cols }),
    ...(cursor === undefined ? {} : { cursor }),
  }).split('\n');
}

function heatmapDayLines(state: EventsViewState, cols?: number): string[] {
  if (state.heatmapCursor === undefined) return [];
  const trans = t();
  const events = state.heatmapDay ?? [];
  const heading = fmt(trans.calendar.heatmap.dayCount, {
    date: state.heatmapCursor,
    count: events.length,
    sep: glyph.sep(),
  });
  return [
    '',
    ...wrappedIndentedLines(heading, cols, type.heading),
    ...(events.length === 0
      ? wrappedIndentedLines(trans.calendar.heatmap.dayEmpty, cols, type.hint)
      : events.flatMap((event) =>
          wrappedIndentedLines(
            `${eventWhen(event)}  ${glyph.sep()}  ${event.title}`,
            cols,
            type.body,
          ),
        )),
  ];
}

function statusLines(state: EventsViewState, cols?: number): string[] {
  if (!state.statusMessage) return [];
  const message =
    state.statusAt === undefined
      ? type.hint(state.statusMessage)
      : confirmation(state.statusMessage, state.statusAt);
  return [...wrappedIndentedLines(message, cols, (value) => value), ''];
}

export function renderEvents(
  state: EventsViewState,
  now: Date,
  bodyRows = 100,
  cols?: number,
): string[] {
  const trans = t();
  const notice = state.stale
    ? offlineNotice(cols ?? Number.POSITIVE_INFINITY, state.staleSince)
    : [];
  switch (state.mode) {
    case 'loading':
      return loadingStateLines(trans.calendar.loading, cols, bodyRows);
    case 'hub':
      return renderEventsHub(
        {
          events: state.events ?? [],
          selected: state.hubField?.selectedIndex ?? 0,
          notice: [...notice, ...statusLines(state, cols)],
        },
        now,
        bodyRows,
        cols ?? Number.POSITIVE_INFINITY,
      );
    case 'heatmap':
      return [
        ...notice,
        ...(state.heatmapBuckets && state.heatmapBuckets.length > 0
          ? [
              ...heatmapLines(state.heatmapBuckets, now, cols, state.heatmapCursor),
              ...heatmapDayLines(state, cols),
            ]
          : emptyStateLines('calendar', trans.calendar.noEvents, cols, bodyRows - notice.length)),
      ];
    case 'list': {
      if (!state.listField) return [];
      const context =
        state.listNotice === undefined
          ? notice
          : [
              ...notice,
              ...wrappedIndentedLines(state.listTitle ?? '', cols, type.heading),
              '',
              ...emptyStateLines(
                'calendar',
                state.listNotice,
                cols,
                bodyRows -
                  notice.length -
                  wrappedIndentedLines(state.listTitle ?? '', cols, type.heading).length -
                  state.listField.render(Number.POSITIVE_INFINITY, cols).length -
                  2,
              ),
              '',
            ];
      return renderListFieldWithContext(context, state.listField, bodyRows, cols);
    }
    case 'detail': {
      const headerText = [type.heading(state.detailTitle ?? ''), type.hint(state.detailMeta ?? '')];
      const plainHeader = headerText.flatMap((line) =>
        wrappedIndentedLines(line, cols, (value) => value),
      );
      const body = [
        '',
        ...(state.detailDescription
          ? state.detailDescription
              .split('\n')
              .flatMap((line) => wrappedIndentedLines(line, cols, type.body))
          : wrappedIndentedLines(trans.calendar.noDescription, cols, type.hint)),
        '',
        ...statusLines(state, cols),
      ];
      const fieldRows = state.detailField?.render(Number.POSITIVE_INFINITY, cols ?? 80).length ?? 0;
      const picture = pictureBeside(
        renderBitmap(eventIcon(state.detailTitle ?? '', state.detailDescription ?? '')),
        headerText,
        cols ?? Number.POSITIVE_INFINITY,
      );
      const withPicture =
        picture !== undefined &&
        (!Number.isFinite(bodyRows) ||
          notice.length + picture.length + body.length + fieldRows <= bodyRows);
      const context = [...notice, ...(withPicture ? picture : plainHeader), ...body];
      return state.detailField
        ? renderListFieldWithContext(context, state.detailField, bodyRows, cols)
        : Number.isFinite(bodyRows)
          ? context.slice(0, Math.max(0, Math.floor(bodyRows)))
          : context;
    }
    case 'search':
      return [...notice, ...(state.searchField?.render(cols) ?? [])];
    case 'error': {
      const message = state.errorMessage ?? trans.calendar.error;
      const hint = wrappedIndentedLines(trans.calendar.errorHint, cols, type.hint);
      const plain = [...wrappedIndentedLines(message, cols, type.body), ...hint, ''];
      const fieldRows = state.errorField?.render(Number.POSITIVE_INFINITY, cols).length ?? 0;
      const context = offlineContext(type.body(message), hint, plain, cols, bodyRows - fieldRows);
      if (state.errorField) {
        return renderListFieldWithContext(context, state.errorField, bodyRows, cols);
      }
      return Number.isFinite(bodyRows)
        ? context.slice(0, Math.max(0, Math.floor(bodyRows)))
        : context;
    }
    default:
      return [];
  }
}
