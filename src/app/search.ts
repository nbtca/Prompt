import type { Calendar } from '@nbtca/nbtcal';
import type { Timetable } from '@nbtca/nbtcal/timetable';
import { searchEvents } from '../features/calendar-query.js';
import { eventWhen, toDisplayEvent } from '../features/calendar.js';
import type { ListedDoc } from '../features/docs.js';
import {
  clipAnsiToVisualWidth,
  padEndV,
  truncate,
  visualWidth,
  wrapAnsiWithIndent,
} from '../core/text.js';
import { bodyEdge, glyph, space, type } from '../core/theme.js';
import { fmt, t } from '../i18n/index.js';
import type { MenuOption } from '../core/components/menu.js';
import { ListField, computeMaxVisible, renderListFieldWithContext } from './fields/list-field.js';
import { TextField } from './fields/text-field.js';
import { matchesInitials } from '../core/pinyin.js';
import { pickIcon } from '../core/icons.js';
import type { ViewId } from './keys.js';
import type { ViewIntent } from './view.js';

/** Where a result leads: the tab to open and what to show there. */
export interface SearchHit {
  group: 'events' | 'docs' | 'courses';
  label: string;
  hint?: string;
  target: { view: ViewId; intent: ViewIntent };
}

export interface SearchSources {
  calendar?: Pick<Calendar, 'inRange'> | undefined;
  /** Listed docs, each with the section it belongs to so a section name finds its documents. */
  docs?: readonly (ListedDoc & { section?: string })[] | undefined;
  timetable?: Pick<Timetable, 'meetings'> | undefined;
}

const PER_GROUP = 8;
const PREVIEW_ROWS = 6;

function includes(haystack: string | undefined, needle: string): boolean {
  const text = haystack ?? '';
  return text.toLowerCase().includes(needle) || matchesInitials(text, needle);
}

/** Searches whatever each tab already holds locally; nothing here touches the network. */
export function searchAll(query: string, sources: SearchSources, now: Date): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: SearchHit[] = [];

  if (sources.calendar) {
    const { upcoming, past } = searchEvents(sources.calendar, q, now);
    const shown = [...upcoming, ...past].slice(0, PER_GROUP).map((event) => ({
      event,
      display: toDisplayEvent(event),
    }));
    const whenWidth = Math.max(0, ...shown.map(({ display }) => visualWidth(eventWhen(display))));
    for (const { event, display } of shown) {
      hits.push({
        group: 'events',
        label: `${padEndV(eventWhen(display), whenWidth)}  ${display.title}`,
        hint: display.location,
        target: {
          view: 'events',
          intent: { kind: 'event', uid: event.uid, start: event.start.getTime() },
        },
      });
    }
  }

  if (sources.docs) {
    const docs = sources.docs.filter(
      (doc) =>
        includes(doc.title, q) ||
        includes(doc.name, q) ||
        includes(doc.summary, q) ||
        includes(doc.section, q),
    );
    for (const doc of docs.slice(0, PER_GROUP)) {
      hits.push({
        group: 'docs',
        label: doc.title || doc.name,
        ...(doc.summary || doc.section ? { hint: doc.summary || doc.section } : {}),
        target: { view: 'docs', intent: { kind: 'doc', path: doc.path } },
      });
    }
  }

  if (sources.timetable) {
    const seen = new Set<string>();
    for (const meeting of sources.timetable.meetings) {
      if (seen.size >= PER_GROUP) break;
      if (seen.has(meeting.courseName)) continue;
      const teachers = meeting.teacherNames.join(' ');
      if (
        !includes(meeting.courseName, q) &&
        !includes(meeting.location ?? '', q) &&
        !includes(teachers, q)
      ) {
        continue;
      }
      seen.add(meeting.courseName);
      hits.push({
        group: 'courses',
        label: meeting.courseName,
        ...(meeting.location ? { hint: meeting.location } : {}),
        target: { view: 'schedule', intent: { kind: 'course', name: meeting.courseName } },
      });
    }
  }

  return hits;
}

function groupTitle(group: SearchHit['group']): string {
  const trans = t().search;
  return { events: trans.groupEvents, docs: trans.groupDocs, courses: trans.groupCourses }[group];
}

/** The search overlay: a query field, then a list of results grouped by kind. */
export class GlobalSearch {
  private field = new TextField({
    message: t().search.prompt,
    placeholder: t().search.placeholder,
    allowEmpty: true,
  });
  private results: ListField | undefined;
  private hits: SearchHit[] = [];
  private query = '';

  constructor(private readonly sources: () => SearchSources) {}

  get typing(): boolean {
    return this.results === undefined;
  }

  /** Returns a hit to open, 'close' to dismiss, or undefined to stay open. */
  handleKey(key: string, bodyRows: number): SearchHit | 'close' | undefined {
    if (this.results) {
      const result = this.results.handleKey(key);
      if (result.cancelled) return 'close';
      if (result.selected === undefined) return undefined;
      return this.hits[Number(result.selected)];
    }
    if (key === '\x1b[B' && this.field.currentValue.trim()) return this.submit(bodyRows);
    const result = this.field.handleKey(key);
    if (result.cancelled) return 'close';
    if (result.submitted === undefined) return undefined;
    return this.submit(bodyRows);
  }

  private submit(bodyRows: number): SearchHit | 'close' | undefined {
    this.query = this.field.currentValue.trim();
    if (!this.query) return 'close';
    this.hits = searchAll(this.query, this.sources(), new Date());
    if (this.hits.length === 0) {
      this.field = new TextField({
        message: fmt(t().search.noResults, { query: this.query }),
        placeholder: t().search.placeholder,
        allowEmpty: true,
      });
      return undefined;
    }
    this.results = this.buildResults(bodyRows);
    return undefined;
  }

  /** Esc from the results returns to a fresh query; Esc from the query closes. */
  back(): boolean {
    if (!this.results) return false;
    this.results = undefined;
    this.field = new TextField({
      message: t().search.prompt,
      placeholder: t().search.placeholder,
      allowEmpty: true,
    });
    return true;
  }

  /** Matches for the query so far, so the user sees what Enter would open before pressing it. */
  private previewLines(query: string, hits: SearchHit[], cols: number, rows: number): string[] {
    const trans = t().search;
    if (hits.length === 0) {
      return [
        ...wrapAnsiWithIndent(type.muted(fmt(trans.noResults, { query })), cols, space.indent),
        '',
      ];
    }
    const room = Math.max(0, Math.min(PREVIEW_ROWS, rows - 2));
    const shown = hits.slice(0, room);
    const labelWidth = Math.min(40, Math.max(0, ...shown.map((hit) => visualWidth(hit.label))));
    const lines = shown.map((hit) => {
      const label = truncate(hit.label, labelWidth, pickIcon('…', '~'));
      const line = `${space.indent}  ${padEndV(label, labelWidth)}  ${type.muted(groupTitle(hit.group))}`;
      return clipAnsiToVisualWidth(line, bodyEdge(cols));
    });
    const more = [
      '',
      `${space.indent}${type.hint(
        fmt(trans.previewMore, {
          count: hits.length,
          enter: glyph.enter(),
          down: pickIcon('↓', 'down'),
        }),
      )}`,
    ];
    return [...lines, ...more, ''];
  }

  private buildResults(bodyRows: number): ListField {
    const labelWidth = Math.max(0, ...this.hits.map((hit) => visualWidth(hit.label)));
    const dot = glyph.sep();
    const options: MenuOption[] = this.hits.map((hit, index) => ({
      value: String(index),
      label: padEndV(hit.label, Math.min(labelWidth, 48)),
      hint: hit.hint ? `${groupTitle(hit.group)} ${dot} ${hit.hint}` : groupTitle(hit.group),
      hintColumn: true,
    }));
    return new ListField({ options, maxVisible: computeMaxVisible(bodyRows) });
  }

  render(cols: number, bodyRows: number): string[] {
    const trans = t().search;
    const heading = wrapAnsiWithIndent(type.heading(trans.title), cols, space.indent);
    if (!this.results) {
      const docsNote = this.sources().docs
        ? []
        : wrapAnsiWithIndent(type.muted(trans.docsOffline), cols, space.indent);
      const query = this.field.currentValue.trim();
      const preview = query ? searchAll(query, this.sources(), new Date()) : [];
      return [
        ...heading,
        '',
        ...this.field.render(cols),
        '',
        ...(query ? this.previewLines(query, preview, cols, bodyRows - heading.length - 4) : []),
        ...docsNote,
      ];
    }
    this.results.setMaxVisible(computeMaxVisible(bodyRows - 2));
    const summary = wrapAnsiWithIndent(
      type.hint(fmt(trans.results, { query: this.query, count: this.hits.length })),
      cols,
      space.indent,
    );
    return renderListFieldWithContext([...heading, ...summary, ''], this.results, bodyRows, cols);
  }
}
