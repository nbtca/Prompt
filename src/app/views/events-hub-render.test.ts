import { beforeAll, describe, expect, it } from 'vitest';
import type { CalendarEvent } from '@nbtca/nbtcal';
import { campusDateTime } from '@nbtca/nbtcal/timetable';
import { renderEvents, type EventsViewState } from './events-render.js';
import { offlineNotice } from '../chrome.js';
import { ListField } from '../fields/list-field.js';
import { resetIconCache } from '../../core/icons.js';
import { stripAnsi, visualWidth } from '../../core/text.js';
import { setLanguage } from '../../i18n/index.js';

beforeAll(() => {
  setLanguage('en');
  process.env['NBTCA_ICON_MODE'] = 'unicode';
  resetIconCache();
});

const now = campusDateTime('2026-07-15', '12:00');

function event(title: string, date: string, over: Partial<CalendarEvent> = {}): CalendarEvent {
  const start = campusDateTime(date, '19:00');
  return {
    uid: title,
    title,
    location: `${title} room`,
    description: `About ${title}.`,
    start,
    end: new Date(start.getTime() + 3_600_000),
    isAllDay: false,
    recurring: false,
    ...over,
  };
}

function hub(events: CalendarEvent[], selected = 0, over: Partial<EventsViewState> = {}) {
  const hubField = new ListField({
    options: events.map((e) => ({ value: e.uid, label: e.uid })),
    initialIndex: selected,
  });
  const state: EventsViewState = { mode: 'hub', events, hubField, ...over };
  return (bodyRows: number, cols: number): string[] =>
    renderEvents(state, now, bodyRows, cols).map(stripAnsi);
}

const many = Array.from({ length: 12 }, (_, index) =>
  event(`Event${String(index)}`, `2026-07-${String(16 + index)}`),
);

describe('events hub', () => {
  it('lists each event with its day, time and place, and counts down to the next one', () => {
    const lines = hub([event('Talk', '2026-07-15'), event('Lab', '2026-07-17')], 1)(19, 80);
    expect(lines.find((line) => line.includes('Talk'))).toMatch(
      /^ {3}● 07-15 Wed {2}19:00 {2}Talk {3}Talk room {3}in 7h 0m$/,
    );
    expect(lines.find((line) => line.includes('Lab'))).toMatch(
      /^ {3}→ 07-17 Fri {2}19:00 {2}Lab {4}Lab room$/,
    );
    expect(lines.join('\n')).toContain('[p] Past Events');
  });

  it('previews the selected event beside the list only in a wide window', () => {
    const render = hub([event('Talk', '2026-07-16'), event('Lab', '2026-07-17')], 1);
    const wide = render(30, 120).join('\n');
    expect(wide).toContain('About Lab.');
    expect(wide).toContain('Lab room');
    expect(wide).toContain('in 2d 7h');
    expect(wide).not.toContain('About Talk.');
    expect(render(30, 80).join('\n')).not.toContain('About Lab.');
  });

  it('keeps the same height whichever event is selected, so the page does not jump', () => {
    const long = event('Long', '2026-07-16', { description: 'word '.repeat(400) });
    const events = [long, event('Short', '2026-07-17')];
    expect(hub(events, 0)(35, 120)).toHaveLength(hub(events, 1)(35, 120).length);
    expect(hub(events, 0)(35, 120).join('\n')).toContain('⏎ open');
  });

  it.each([0, 6, 11])(
    'keeps event %i in view when the list is longer than the page',
    (selected) => {
      const lines = hub(many, selected)(10, 80);
      expect(lines.length).toBeLessThanOrEqual(10);
      const cursor = lines.filter((line) => line.includes('→'));
      expect(cursor).toHaveLength(1);
      expect(cursor[0]).toContain(`Event${String(selected)} `);
      expect(lines.join('\n')).toMatch(/\d+ (more )?(above|below)|more/i);
    },
  );

  it.each([
    ['en', 3, 20],
    ['en', 5, 20],
    ['en', 12, 20],
    ['zh', 5, 20],
    ['zh', 9, 34],
    ['en', 8, 100],
    ['zh', 35, 120],
  ] as const)('fits a %s body of %i rows and %i columns', (language, bodyRows, cols) => {
    setLanguage(language);
    try {
      const events = [
        event('国际创新创业项目成果展示交流活动', '2026-07-16'),
        event('International innovation competition', '2026-07-17', { recurring: true }),
        ...many.slice(3),
      ];
      const lines = hub(events, 1)(bodyRows, cols);
      expect(lines.length).toBeLessThanOrEqual(bodyRows);
      expect(Math.max(...lines.map(visualWidth))).toBeLessThanOrEqual(cols);
      expect(lines.every((line) => !line.includes('\n'))).toBe(true);
      expect(lines.filter((line) => line.includes('→'))).toHaveLength(1);
    } finally {
      setLanguage('en');
    }
  });

  it.each([5, 12, 19])('keeps the actions under an empty calendar in %i rows', (bodyRows) => {
    const lines = hub([])(bodyRows, 80);
    expect(lines.length).toBeLessThanOrEqual(bodyRows);
    expect(lines.join('\n')).toContain('No upcoming events');
    expect(lines.join('\n')).toContain('[s]');
  });

  it('opens with the shared offline notice when the feed is stale', () => {
    const lines = hub([event('Talk', '2026-07-16')], 0, { stale: true })(30, 80);
    expect(lines.slice(0, 2)).toEqual(offlineNotice(80).map(stripAnsi));
  });

  it('says all day instead of a time and marks recurring events', () => {
    const lines = hub([
      event('Fair', '2026-07-16', { isAllDay: true }),
      event('Sync', '2026-07-17', { recurring: true }),
    ])(19, 80);
    expect(lines.find((line) => line.includes('Fair'))).toContain('All day');
    expect(lines.find((line) => line.includes('Sync'))).toContain('Sync ↻');
  });
});
