import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { createCalendar, parseCalendar, type CalendarEvent } from '@nbtca/nbtcal';
import {
  toDisplayEvent,
  eventRecord,
  loadRecentCalendar,
  renderEventsTable,
  renderCountdownBanner,
  renderEventBrief,
  renderEventBriefLines,
  exportEventIcs,
  eventTimeRange,
  withoutDuplicateOccurrences,
  tidyCjkSpacing,
} from './calendar.js';
import chalk from 'chalk';
import { setLanguage } from '../i18n/index.js';
import { stripAnsi, visualWidth } from '../core/text.js';
import { resetIconCache } from '../core/icons.js';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { saveFeedCache } from './calendar-store.js';

beforeAll(() => {
  setLanguage('en');
});

function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    uid: 'test-uid',
    title: 'Test Event',
    start: new Date('2025-06-17T10:00:00'),
    end: new Date('2025-06-17T11:00:00'),
    isAllDay: false,
    location: 'Room 101',
    description: 'Some description',
    recurring: false,
    ...overrides,
  };
}

describe('toDisplayEvent', () => {
  it('maps a basic event', () => {
    const e = makeEvent();
    const result = toDisplayEvent(e);
    expect(result.title).toBe('Test Event');
    expect(result.location).toBe('Room 101');
    expect(result.description).toBe('Some description');
    expect(result.startDate).toBe(e.start);
  });

  it('null title falls back to "Untitled Event"', () => {
    const e = makeEvent({ title: null });
    const result = toDisplayEvent(e);
    expect(result.title).toBe('Untitled Event');
  });

  it('null location falls back to "TBD"', () => {
    const e = makeEvent({ location: null });
    const result = toDisplayEvent(e);
    expect(result.location).toBe('TBD');
  });

  it('null description becomes empty string', () => {
    const e = makeEvent({ description: null });
    const result = toDisplayEvent(e);
    expect(result.description).toBe('');
  });

  it('sanitizes remote terminal control sequences and single-line fields', () => {
    const result = toDisplayEvent(
      makeEvent({
        title: 'Title\nforged\u001B]52;c;YWJj\u0007',
        location: 'Room\t1\u001B[31m',
        description: 'line one\nline two\u001B[2J',
      }),
    );
    expect(result.title).toBe('Title forged');
    expect(result.location).toBe('Room 1');
    expect(result.description).toBe('line one\nline two');
  });

  it('all-day event yields empty time string', () => {
    const e = makeEvent({ isAllDay: true });
    const result = toDisplayEvent(e);
    expect(result.time).toBe('');
  });

  it('non-all-day event has a time string', () => {
    const e = makeEvent({ isAllDay: false });
    const result = toDisplayEvent(e);
    expect(result.time).not.toBe('');
    expect(result.time).toMatch(/^\d{2}:\d{2}$/);
  });

  it('startDate is the same Date instance as e.start', () => {
    const e = makeEvent();
    const result = toDisplayEvent(e);
    expect(result.startDate).toBe(e.start);
  });

  it('different-year date includes the year in date string', () => {
    const futureDate = new Date(2099, 5, 17, 10, 0, 0);
    const e = makeEvent({ start: futureDate, end: futureDate });
    const result = toDisplayEvent(e);
    expect(result.date).toContain('2099');
  });

  it('same-year date omits the year', () => {
    const now = new Date();
    const sameYear = new Date(now.getFullYear(), 6, 1, 10, 0, 0);
    const e = makeEvent({ start: sameYear, end: sameYear });
    const result = toDisplayEvent(e);
    expect(result.date).not.toContain(String(now.getFullYear()));
    expect(result.date).toMatch(/^\d{2}-\d{2}$/);
  });
});

describe('toDisplayEvent recurring/uid', () => {
  it('carries recurring and uid from the source event', () => {
    const e = makeEvent({ recurring: true, uid: 'abc-123' });
    const result = toDisplayEvent(e);
    expect(result.recurring).toBe(true);
    expect(result.uid).toBe('abc-123');
  });
});

describe('renderEventsTable recurring marker', () => {
  it('prefixes recurring events with the ascii recurring marker', () => {
    process.env['NBTCA_ICON_MODE'] = 'ascii';
    resetIconCache();
    const events = [toDisplayEvent(makeEvent({ title: 'Weekly Sync', recurring: true }))];
    const out = stripAnsi(renderEventsTable(events, { color: false }));
    process.env['NBTCA_ICON_MODE'] = 'unicode';
    resetIconCache();
    expect(out).toContain('~ Weekly Sync');
  });
  it('does not mark non-recurring events', () => {
    process.env['NBTCA_ICON_MODE'] = 'ascii';
    resetIconCache();
    const events = [toDisplayEvent(makeEvent({ title: 'One Off', recurring: false }))];
    const out = stripAnsi(renderEventsTable(events, { color: false }));
    process.env['NBTCA_ICON_MODE'] = 'unicode';
    resetIconCache();
    expect(out).not.toContain('~ One Off');
    expect(out).toContain('One Off');
  });

  it('uses a complete compact layout on narrow terminals', () => {
    process.env['NBTCA_ICON_MODE'] = 'ascii';
    resetIconCache();
    const event = toDisplayEvent(
      makeEvent({
        title: 'International developer conference',
        location: 'Engineering building room 201',
        recurring: true,
      }),
    );
    const lines = renderEventsTable([event], { color: false, width: 20 }).split('\n');
    const text = lines.join('').replace(/\s/gu, '');
    process.env['NBTCA_ICON_MODE'] = 'unicode';
    resetIconCache();

    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toContain('Internationaldeveloperconference');
    expect(text).toContain('Engineeringbuildingroom201');
    expect(text).toContain('~');
    expect(text).toContain('@');
  });

  it('drops compact indentation when a wide glyph would overflow', () => {
    const event = toDisplayEvent(makeEvent({ title: '界abc', location: 'Lab' }));
    const lines = renderEventsTable([event], { color: false, width: 4 }).split('\n');

    expect(lines.every((line) => visualWidth(line) <= 4)).toBe(true);
  });

  it('keeps the table layout when enough columns are available', () => {
    const event = toDisplayEvent(makeEvent());
    const lines = stripAnsi(renderEventsTable([event], { color: false, width: 80 })).split('\n');

    expect(lines[0]).toContain('Date & Time');
    expect(lines[0]).toContain('Event Name');
    expect(lines[0]).toContain('Location');
  });

  it('wraps the empty state to the terminal width', () => {
    const lines = renderEventsTable([], { color: false, width: 8 }).split('\n');

    expect(lines.every((line) => visualWidth(line) <= 8)).toBe(true);
    expect(lines.join('').replace(/\s/gu, '')).toBe('Noupcomingevents');
  });
});

describe('renderEventBrief', () => {
  const e = toDisplayEvent(
    makeEvent({ title: 'Hack Night', start: new Date('2026-07-15T20:00:00') }),
  );

  it('includes the date/time and title', () => {
    const out = stripAnsi(renderEventBrief(e, new Date('2026-07-15T09:00:00')));
    expect(out).toContain('Hack Night');
    expect(out).toMatch(/20:00/);
  });

  it('marks a recurring event', () => {
    const recurring = toDisplayEvent(
      makeEvent({ title: 'Weekly Sync', recurring: true, start: new Date('2026-07-15T20:00:00') }),
    );
    const out = stripAnsi(renderEventBrief(recurring, new Date('2026-07-15T09:00:00')));
    expect(out).toContain('Weekly Sync');
  });

  it('grades the date by how close the event is', () => {
    const now = new Date('2026-07-15T09:00:00');
    const level = chalk.level;
    chalk.level = 3;
    try {
      const at = (iso: string) =>
        renderEventBrief(toDisplayEvent(makeEvent({ title: 'X', start: new Date(iso) })), now);
      expect(at('2026-07-15T20:00:00')).toMatch(/\x1b\[1m/);
      expect(at('2026-07-16T20:00:00')).toMatch(/38;2;14;165;233/);
      expect(at('2026-07-16T20:00:00')).not.toMatch(/\x1b\[1m/);
      const thisWeek = at('2026-07-18T20:00:00');
      const muted = /\x1b\[38;2;124;133;148m\d/;
      expect(thisWeek.slice(0, thisWeek.indexOf('X'))).not.toMatch(muted);
      expect(at('2026-08-20T20:00:00')).toMatch(muted);
    } finally {
      chalk.level = level;
    }
  });

  it('dims a leading source tag but leaves the title alone', () => {
    const now = new Date('2026-07-15T09:00:00');
    const tagged = toDisplayEvent(
      makeEvent({ title: '[NBT] Exam week', start: new Date('2026-08-20T20:00:00') }),
    );
    expect(stripAnsi(renderEventBrief(tagged, now))).toContain('[NBT] Exam week');
  });

  it('leaves a bracket that is not a separated tag exactly as written', () => {
    const now = new Date('2026-07-15T09:00:00');
    const odd = toDisplayEvent(
      makeEvent({ title: '[NBT]squashed', start: new Date('2026-08-20T20:00:00') }),
    );
    expect(stripAnsi(renderEventBrief(odd, now))).toContain('[NBT]squashed');
  });

  it('starts all-day and timed titles in the same column', () => {
    const now = new Date('2026-07-15T09:00:00');
    const allDay = toDisplayEvent(
      makeEvent({ title: 'Open day', isAllDay: true, start: new Date('2026-07-16T00:00:00') }),
    );
    const timed = toDisplayEvent(
      makeEvent({ title: 'Hack Night', start: new Date('2026-07-16T20:00:00') }),
    );
    const allDayLine = stripAnsi(renderEventBrief(allDay, now));
    const timedLine = stripAnsi(renderEventBrief(timed, now));
    expect(allDayLine.indexOf('Open day')).toBe(timedLine.indexOf('Hack Night'));
  });

  it('keeps the marker indented and hangs wrapped lines under the date', () => {
    const now = new Date('2026-07-15T09:00:00');
    const long = toDisplayEvent(
      makeEvent({
        title: 'Evening talk on Rust ownership and the borrow checker',
        start: new Date('2026-07-15T20:00:00'),
      }),
    );
    const width = visualWidth(stripAnsi(renderEventBrief(long, now)));
    const lines = renderEventBriefLines(long, now, width - 1).map(stripAnsi);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => visualWidth(line) < width)).toBe(true);
    expect(lines[0]).toMatch(/^ {3}● 07-15/);
    expect(lines.slice(1).every((line) => /^ {5}\S/.test(line))).toBe(true);
  });

  it('does not throw for an event on a different day than now', () => {
    const future = toDisplayEvent(
      makeEvent({ title: 'Next Week', start: new Date('2026-07-22T20:00:00') }),
    );
    expect(() => renderEventBrief(future, new Date('2026-07-15T09:00:00'))).not.toThrow();
  });
});

describe('renderCountdownBanner', () => {
  it('shows the next event title and a d/h countdown', () => {
    process.env['NBTCA_ICON_MODE'] = 'ascii';
    resetIconCache();
    const now = new Date('2026-03-25T12:00:00');
    const e = toDisplayEvent(
      makeEvent({
        title: 'Hack Night',
        start: new Date('2026-03-28T16:00:00'),
        end: new Date('2026-03-28T18:00:00'),
      }),
    );
    const out = stripAnsi(renderCountdownBanner(e, now));
    process.env['NBTCA_ICON_MODE'] = 'unicode';
    resetIconCache();
    expect(out).toContain('Next');
    expect(out).toContain('Hack Night');
    expect(out).toMatch(/3d/);
  });
  it('wraps a complete long countdown banner at twenty columns', () => {
    const now = new Date('2026-09-30T09:30:00');
    const title = 'International innovation and entrepreneurship competition';
    const event = toDisplayEvent(
      makeEvent({
        title,
        start: new Date('2026-10-01T09:30:00'),
        end: new Date('2026-10-01T11:30:00'),
      }),
    );
    const lines = renderCountdownBanner(event, now, 20).split('\n');
    const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toContain(title.replace(/\s/g, ''));
    expect(text).toContain('Next');
    expect(text).toContain('1d0h');
    expect(lines.filter((line) => /[●*]/u.test(stripAnsi(line)))).toHaveLength(1);
  });
  it('spells the countdown out in Chinese', () => {
    setLanguage('zh');
    try {
      const event = toDisplayEvent(makeEvent({ start: new Date('2026-09-27T13:00:00+08:00') }));
      const out = stripAnsi(renderCountdownBanner(event, new Date('2026-09-26T19:06:00+08:00')));
      expect(out).toContain('还有 17 小时 54 分钟');
    } finally {
      setLanguage('en');
    }
  });
  it('returns empty string when there is no event', () => {
    expect(renderCountdownBanner(undefined, new Date())).toBe('');
  });
});

describe('exportEventIcs', () => {
  it('writes a valid .ics file and returns its path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ics-'));
    try {
      const event = {
        uid: 'u1',
        title: 'Hack Night',
        start: new Date('2026-03-25T12:00:00Z'),
        end: new Date('2026-03-25T14:00:00Z'),
        isAllDay: false,
        location: 'Lab',
        description: null,
        recurring: false,
      };
      const res = exportEventIcs(event, dir);
      expect(res.ok).toBe(true);
      expect(res.path).toBe(join(dir, 'Hack-Night.ics'));
      const contents = readFileSync(res.path, 'utf-8');
      expect(contents).toContain('BEGIN:VCALENDAR');
      expect(contents).toContain('SUMMARY:Hack Night');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns ok:false on an unwritable directory instead of throwing', () => {
    const event = {
      uid: 'u1',
      title: 'X',
      start: new Date(),
      end: null,
      isAllDay: false,
      location: null,
      description: null,
      recurring: false,
    };
    const res = exportEventIcs(event, '/nonexistent-dir-xyz-123');
    expect(res.ok).toBe(false);
    expect(res.error).toBeTruthy();
  });

  it('does not overwrite an existing file — uses a -N suffix', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ics-'));
    try {
      const event = {
        uid: 'u1',
        title: 'Hack Night',
        start: new Date('2026-03-25T12:00:00Z'),
        end: null,
        isAllDay: false,
        location: null,
        description: null,
        recurring: false,
      };
      const first = exportEventIcs(event, dir);
      const second = exportEventIcs(event, dir);
      expect(first.path).toBe(join(dir, 'Hack-Night.ics'));
      expect(second.path).toBe(join(dir, 'Hack-Night-1.ics'));
      expect(second.ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('eventTimeRange', () => {
  beforeAll(() => {
    process.env['NBTCA_ICON_MODE'] = 'unicode';
    resetIconCache();
  });

  const year = new Date().getFullYear();
  const at = (value: string) => new Date(`${year}-${value}`);

  it('joins a same-day end time to the start', () => {
    const event = makeEvent({ start: at('06-17T19:00:00'), end: at('06-17T21:30:00') });
    expect(eventTimeRange(event)).toBe('06-17 19:00–21:30');
  });

  it('spells out the end date when an event runs past midnight', () => {
    const event = makeEvent({ start: at('06-17T22:00:00'), end: at('06-18T02:00:00') });
    expect(eventTimeRange(event)).toBe('06-17 22:00 – 06-18 02:00');
  });

  it('shows only the start when there is no later end', () => {
    expect(eventTimeRange(makeEvent({ start: at('06-17T19:00:00'), end: null }))).toBe(
      '06-17 19:00',
    );
  });

  it('treats an all-day end date as exclusive', () => {
    const oneDay = makeEvent({ isAllDay: true, start: at('06-17T00:00:00'), end: null });
    const threeDays = makeEvent({
      isAllDay: true,
      start: at('06-17T00:00:00'),
      end: at('06-20T00:00:00'),
    });
    expect(eventTimeRange(oneDay)).toBe('06-17');
    expect(eventTimeRange(threeDays)).toBe('06-17 – 06-19');
  });
});

describe('withoutDuplicateOccurrences', () => {
  const series = (uid: string) =>
    [
      'BEGIN:VEVENT',
      `UID:${uid}`,
      'DTSTART:20261113T123000Z',
      'DTEND:20261113T143000Z',
      'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=FR',
      'SUMMARY:NWDC',
      'END:VEVENT',
    ].join('\r\n');
  const feed = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    series('apple-uid'),
    series('google-uid'),
    'BEGIN:VEVENT',
    'UID:other',
    'DTSTART:20261127T123000Z',
    'DTEND:20261127T143000Z',
    'SUMMARY:Study group',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const calendar = withoutDuplicateOccurrences(createCalendar(parseCalendar(feed)));
  const start = new Date('2026-11-01T00:00:00+08:00');
  const end = new Date('2026-12-01T00:00:00+08:00');

  it('lists an occurrence that two UIDs share once', () => {
    const titles = calendar.inRange(start, end).map((event) => event.title);
    expect(titles).toEqual(['NWDC', 'NWDC', 'Study group']);
  });

  it('counts it once in day and week heatmaps', () => {
    const days = calendar.heatmap({ start, end, bucket: 'day' });
    expect(days.find((bucket) => bucket.date === '2026-11-27')?.count).toBe(2);
    expect(days.find((bucket) => bucket.date === '2026-11-13')?.count).toBe(1);
    const weeks = calendar.heatmap({ start, end, bucket: 'week' });
    expect(weeks.find((bucket) => bucket.date === '2026-11-23')?.count).toBe(2);
  });
});

describe('tidyCjkSpacing', () => {
  it('drops half-width spaces around full-width brackets', () => {
    expect(tidyCjkSpacing('NWDC （待定）')).toBe('NWDC（待定）');
    expect(tidyCjkSpacing('【通知】 例会')).toBe('【通知】例会');
  });

  it('leaves ASCII brackets and plain text alone', () => {
    expect(tidyCjkSpacing('Hackathon (draft)')).toBe('Hackathon (draft)');
  });
});

describe('eventRecord', () => {
  it('prints the full date, title, and location between tabs', () => {
    const event = toDisplayEvent(makeEvent({ title: 'A\tB' }));
    expect(eventRecord(event)).toBe('2025-06-17 10:00\tA B\tRoom 101');
  });

  it('leaves the time out for an all-day event', () => {
    const event = toDisplayEvent(makeEvent({ isAllDay: true }));
    expect(eventRecord(event)).toBe('2025-06-17\tTest Event\tRoom 101');
  });
});

describe('loadRecentCalendar', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('asks the network only once the saved feed is older than the limit', async () => {
    const hour = 3_600_000;
    vi.stubEnv('XDG_STATE_HOME', mkdtempSync(join(tmpdir(), 'nbtca-recent-')));
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    saveFeedCache('calendar-feed', {
      text: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:test\r\nEND:VCALENDAR\r\n',
      validators: {},
    });

    expect((await loadRecentCalendar(hour)).stale).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    vi.useFakeTimers({ now: Date.now() + hour + 1000, toFake: ['Date'] });
    expect((await loadRecentCalendar(hour)).stale).toBe(true);
    expect(fetchMock).toHaveBeenCalled();
  });
});
