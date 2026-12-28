import type { CalendarEvent } from '@nbtca/nbtcal';
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { setLanguage, t } from '../../i18n/index.js';
import { resetIconCache } from '../../core/icons.js';
import { campusDateTime } from '@nbtca/nbtcal/timetable';
import { stripAnsi, visualWidth } from '../../core/text.js';
import type { AppContext } from '../view.js';
import { offlineNotice } from '../chrome.js';
import { glyph } from '../../core/theme.js';
import type * as CalendarModule from '../../features/calendar.js';
import type { CachedSchedule } from '../../features/schedule-view.js';

const calendarInRange = vi.fn().mockReturnValue([]);
const loadCalendarOrThrowMock = vi.fn().mockResolvedValue({
  inRange: calendarInRange,
  past: vi.fn().mockReturnValue([]),
  next: vi.fn().mockReturnValue([]),
  heatmap: vi.fn().mockReturnValue([]),
});
vi.mock('../../features/calendar.js', async (importOriginal) => {
  const actual = await importOriginal<typeof CalendarModule>();
  return {
    ...actual,
    loadCalendarOrThrow: loadCalendarOrThrowMock,
    loadSchoolCalendarOrCache: vi.fn().mockRejectedValue(new Error('offline')),
  };
});

const { renderHome, homeStatusLine, homeView } = await import('./home.js');

beforeAll(() => {
  setLanguage('en');
  process.env['NBTCA_ICON_MODE'] = 'unicode';
  resetIconCache();
});

const noon = campusDateTime('2026-07-15', '12:00');
const FIXTURE_TERM_KEY = '2020-1';
const FIXTURE_WEEK_ONE = '2020-01-06';

function scheduleWith(
  meetings: { courseName: string; startPeriod: number; location?: string }[] = [],
  unresolvedCount = 0,
): CachedSchedule {
  return {
    weekOneMonday: '2026-07-13',
    timetable: {
      term: { academicYear: '2026', semester: '3' },
      meetings: meetings.map((m) => ({
        sourceId: null,
        courseName: m.courseName,
        teacherNames: [],
        location: m.location ?? null,
        weekday: 3,
        startPeriod: m.startPeriod,
        endPeriod: m.startPeriod,
        weeks: [1],
        kind: 'regular',
      })),
      unresolvedItems: Array.from({ length: unresolvedCount }, (_, itemIndex) => ({
        kind: 'practice',
        itemIndex,
        sourceFields: { kcmc: 'Fitness test' },
      })),
      periods: [
        { period: 1, label: null, start: '08:00', end: '09:40' },
        { period: 2, label: null, start: '14:00', end: '15:40' },
      ],
      calendarDays: [],
      warnings: [],
      fetchedAt: new Date('2026-07-01T00:00:00Z'),
    },
  };
}

function defined<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Expected fixture value');
  return value;
}

describe('homeView ambient picture', () => {
  it('asks for the sky, which follows the hour', () => {
    expect(homeView.ambient()).toEqual({ kind: 'sky' });
  });
});

describe('homeView footer', () => {
  it('offers tab switching and quitting without move or open actions', () => {
    const hint = stripAnsi(homeView.footerHint(5, 80));
    expect(hint).toContain('1-5');
    expect(hint).toContain(t().menu.hintQuit);
    expect(hint).not.toContain(t().menu.hintMove);
    expect(hint).not.toContain(t().menu.hintOpen);
  });

  it('does not offer Esc to go back from the root tab', () => {
    expect(stripAnsi(homeView.footerHint(5, 80))).not.toContain('Esc');
  });

  it('offers line scrolling when the home body overflows', () => {
    expect(homeView.scrollsBody()).toBe(true);
    for (const cols of [20, 40, 80]) {
      const hint = homeView.footerHint(5, cols, true);
      expect(hint).toContain('↑↓');
      expect(hint).toContain('q');
      expect(visualWidth(hint) + 3).toBeLessThanOrEqual(cols);
    }
  });
});

describe('renderHome (schedule-first dashboard)', () => {
  it('shows the classes left today and upcoming events', () => {
    const out = stripAnsi(
      renderHome(
        {
          schedule: scheduleWith([
            { courseName: 'Math', startPeriod: 1 },
            { courseName: 'Physics', startPeriod: 2 },
          ]),
          eventLines: ['  03-25 Hackathon', '  03-28 Study group'],
          loading: false,
        },
        noon,
      ).join('\n'),
    );
    expect(out).toContain('Physics');
    expect(out).toContain('in 2h 0m');
    expect(out).not.toContain('Math');
    expect(out).toContain('Hackathon');
  });

  it('falls back to "no class today" and "no upcoming class" when schedule is empty', () => {
    const out = stripAnsi(
      renderHome({ schedule: scheduleWith(), eventLines: [], loading: false }, noon).join('\n'),
    );
    expect(out).toContain('No classes today');
    expect(out).toContain('No upcoming classes');
  });

  it('points to the term recap once it is ready', () => {
    const render = (recapReady: boolean) =>
      stripAnsi(
        renderHome(
          { schedule: scheduleWith(), eventLines: [], loading: false, recapReady },
          noon,
        ).join('\n'),
      );
    expect(render(true)).toContain('Your term recap is ready');
    expect(render(false)).not.toContain('term recap');
  });

  it('points to the year recap in its season instead of the term recap', () => {
    const out = stripAnsi(
      renderHome(
        {
          schedule: scheduleWith(),
          eventLines: [],
          loading: false,
          recapReady: true,
          yearRecapReady: 2026,
        },
        noon,
      ).join('\n'),
    );
    expect(out).toContain('Your 2026 in review is ready. Press y to open it.');
    expect(out).not.toContain('term recap');
  });

  it('asks to log in instead of showing empty class panels when there is no timetable', () => {
    const trans = t();
    const lines = renderHome(
      { schedule: null, eventLines: ['  03-25 Hackathon'], loading: false },
      noon,
    ).map(stripAnsi);
    const out = lines.join('\n');
    expect(out).toContain(trans.timetable.homeLoginKey);
    expect(out).not.toContain(trans.timetable.noClassToday);
    expect(out).not.toContain(trans.timetable.noNextClass);
    expect(out).not.toContain('%');
    expect(out).toContain('Hackathon');
  });

  it.each(['en', 'zh'] as const)(
    'keeps the login prompt and event status visible at 20×12 in %s',
    (language) => {
      setLanguage(language);
      try {
        const lines = renderHome({ schedule: null, eventsLoadFailed: true }, noon, 7, 20).map(
          stripAnsi,
        );
        expect(lines.length).toBeLessThanOrEqual(7);
        expect(lines.join('').replace(/\s/g, '')).toContain(t().calendar.error.replace(/\s/g, ''));
        expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
      } finally {
        setLanguage('en');
      }
    },
  );

  it('keeps the next-class countdown on one line at forty columns', () => {
    const lines = renderHome(
      {
        schedule: scheduleWith([
          { courseName: 'Advanced Engineering Mathematics', startPeriod: 2, location: 'Bldg 3' },
        ]),
        loading: false,
      },
      noon,
      100,
      40,
    ).map(stripAnsi);
    const banner = defined(lines.find((line) => line.includes('in 2h 0m')));
    expect(banner).toContain('Advanced');
    expect(visualWidth(banner)).toBeLessThanOrEqual(40);
  });

  it('shows a loading state for events before they land', () => {
    const out = stripAnsi(renderHome({ loading: true }, noon).join('\n'));
    expect(out).toContain('Loading');
  });

  it('always returns a non-empty array', () => {
    const out = renderHome({ schedule: scheduleWith() }, noon);
    expect(Array.isArray(out)).toBe(true);
    expect(out.length).toBeGreaterThan(0);
  });

  it('shows real "no upcoming events" copy when the fetch succeeded but returned nothing, not a bare glyph', () => {
    const out = stripAnsi(renderHome({ eventLines: [], loading: false }, noon).join('\n'));
    expect(out).toContain('No upcoming events');
  });

  it.each([2, 4])('keeps the empty status inside a %i-row home body', (bodyRows) => {
    const lines = renderHome({ eventLines: [], loading: false }, noon, bodyRows, 80);
    expect(lines.length).toBeLessThanOrEqual(bodyRows);
    expect(lines.map(stripAnsi).join('\n')).toContain('No upcoming events');
  });

  it('shows an error state when the events fetch failed, distinct from "no events"', () => {
    const out = stripAnsi(renderHome({ eventsLoadFailed: true, loading: false }, noon).join('\n'));
    expect(out).toContain('Failed to load event calendar');
    expect(out).not.toContain('No upcoming events');
  });

  it('puts the shared offline notice above every panel when showing stored events', () => {
    const lines = renderHome(
      { eventLines: ['   09-26  Meetup'], eventsLoadFailed: true },
      noon,
      40,
      80,
    );
    expect(lines.slice(0, 2)).toEqual(offlineNotice(80));
    expect(lines.map(stripAnsi)).toContain('   Events');
  });

  it.each(['en', 'zh'] as const)(
    'fits every generated home label within twenty columns in %s',
    (language) => {
      setLanguage(language);
      try {
        const trans = t();
        const lines = renderHome(
          { loading: false, schedule: scheduleWith([], 123) },
          noon,
          100,
          20,
        );
        const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

        expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
        for (const label of [
          trans.timetable.noNextClass,
          trans.timetable.hubToday,
          trans.timetable.noClassToday,
          trans.timetable.hubUnresolved,
          trans.menu.events,
          trans.calendar.noEvents,
        ]) {
          expect(text).toContain(label.replace(/\s/g, ''));
        }
      } finally {
        setLanguage('en');
      }
    },
  );
});

describe('renderHome adaptive event count', () => {
  const manyEventLines = Array.from(
    { length: 12 },
    (_, i) => `  07-${String(17 + i)}  Event ${String(i)}`,
  );

  it('shows only as many events as fit on a normal-size terminal', () => {
    const out = stripAnsi(
      renderHome(
        {
          schedule: scheduleWith(),
          eventLines: manyEventLines,
          loading: false,
        },
        noon,
        12,
      ).join('\n'),
    );
    const visibleCount = manyEventLines.filter((l) => out.includes(l.trim())).length;
    expect(visibleCount).toBeLessThan(manyEventLines.length);
    expect(visibleCount).toBeGreaterThan(0);
  });

  it('shows more events on a tall terminal, up to everything available', () => {
    const out = stripAnsi(
      renderHome(
        {
          schedule: scheduleWith(),
          eventLines: manyEventLines,
          loading: false,
        },
        noon,
        50,
      ).join('\n'),
    );
    for (const l of manyEventLines) expect(out).toContain(l.trim());
  });

  it.each([
    [
      'Advanced distributed systems',
      '08-03 Campus organizations coordination and planning workshop',
    ],
    ['高级分布式系统与工程实践课程', '08-03 校园组织协调与长期规划工作坊'],
  ])('fits schedule and event data within twenty columns', (courseName, eventLine) => {
    const lines = renderHome(
      {
        schedule: scheduleWith([
          { courseName, startPeriod: 1 },
          { courseName, startPeriod: 2 },
        ]),
        eventLines: [`   ${eventLine}`],
        loading: false,
      },
      noon,
      100,
      20,
    );
    const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toContain(courseName.replace(/\s/g, '').slice(0, 2));
    expect(text).toContain(eventLine.replace(/\s/g, ''));
  });

  it('budgets wrapped events by rendered rows without splitting an event', () => {
    const eventLines = [
      '   08-03 Community planning workshop',
      '   08-04 Student organizations coordination meeting',
      '   08-05 Engineering projects presentation evening',
    ];
    const lines = renderHome(
      {
        schedule: scheduleWith(),
        eventLines,
        loading: false,
      },
      noon,
      12,
      20,
    );
    const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

    expect(lines.length).toBeLessThanOrEqual(12);
    expect(text).toContain(defined(eventLines[0]).replace(/\s/g, ''));
    expect(text).not.toContain(defined(eventLines[1]).replace(/\s/g, ''));
  });

  it('keeps one complete event scrollable when earlier panels fill the viewport', () => {
    const eventLine = '   08-03 Community planning workshop';
    const lines = renderHome(
      {
        schedule: scheduleWith([
          { courseName: 'Mathematics', startPeriod: 1 },
          { courseName: 'Physics', startPeriod: 2 },
        ]),
        eventLines: [eventLine],
        loading: false,
      },
      noon,
      4,
      20,
    );
    const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

    expect(lines.length).toBeGreaterThan(4);
    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toContain(eventLine.replace(/\s/g, ''));
  });
});

describe('renderHome omitted events', () => {
  const eventLines = Array.from(
    { length: 4 },
    (_, i) => `   07-${String(17 + i)}  Event ${String(i)}`,
  );

  it('says how many events are not shown', () => {
    const lines = renderHome({ schedule: scheduleWith(), eventLines, loading: false }, noon, 9, 80);
    const text = lines.map(stripAnsi).join('\n');
    const shown = eventLines.filter((line) => text.includes(line.trim())).length;

    expect(shown).toBeLessThan(eventLines.length);
    expect(text).toContain(`${String(eventLines.length - shown)} more`);
    expect(lines.length).toBeLessThanOrEqual(9);
  });

  it('does not mention omitted events when all of them fit', () => {
    const text = renderHome({ schedule: scheduleWith(), eventLines, loading: false }, noon, 60, 80)
      .map(stripAnsi)
      .join('\n');

    expect(text).not.toContain('more');
  });

  it('keeps the first event reachable when a single wrapped event does not fit the remaining rows', () => {
    const lines = renderHome(
      { eventLines: [`   08-03 Community planning workshop`, ...eventLines], loading: false },
      noon,
      6,
      20,
    );
    const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

    expect(text).toContain('Communityplanningworkshop');
    expect(text).toContain('2more');
  });
});

describe('renderHome next event without a timetable', () => {
  const event: CalendarModule.Event = {
    title: 'Weekly meeting',
    date: '07-16',
    time: '19:00',
    location: 'Room 1',
    description: '',
    startDate: campusDateTime('2026-07-16', '19:00'),
    recurring: false,
    uid: 'weekly',
  };

  it('shows the countdown above the events when there is room', () => {
    const text = renderHome(
      {
        schedule: null,
        nextEvent: event,
        eventLines: ['   07-16  Weekly meeting'],
        loading: false,
      },
      noon,
      24,
      80,
    )
      .map(stripAnsi)
      .join('\n');

    expect(text).toContain('Weekly meeting');
    expect(text).toMatch(/Next.*in 1d 7h/);
  });

  it('drops the countdown before it can push the first event out of view', () => {
    const lines = renderHome(
      {
        schedule: null,
        nextEvent: event,
        eventLines: ['   07-16  Weekly meeting'],
        loading: false,
      },
      noon,
      6,
      80,
    ).map(stripAnsi);

    expect(lines.filter((line) => line.includes('Weekly meeting'))).toHaveLength(1);
  });

  it('does not repeat the countdown when a timetable is present', () => {
    const text = renderHome(
      {
        schedule: scheduleWith(),
        nextEvent: event,
        eventLines: ['   07-16  Weekly meeting'],
        loading: false,
      },
      noon,
      40,
      80,
    )
      .map(stripAnsi)
      .join('\n');

    expect(text).not.toMatch(/Next\s+·\s+Weekly meeting/);
  });
});

describe('renderHome — unresolved items warning', () => {
  it('does not show a warning line when unresolvedCount is 0 or absent', () => {
    const out = stripAnsi(renderHome({ loading: false }, noon).join('\n'));
    expect(out).not.toContain('Needs attention');
  });

  it('shows a warning line with the real count when unresolvedCount > 0', () => {
    const out = stripAnsi(
      renderHome({ loading: false, schedule: scheduleWith([], 3) }, noon).join('\n'),
    );
    expect(out).toContain('Needs attention');
    expect(out).toContain('3');
  });

  it('places the warning after Today and before Events', () => {
    const lines = renderHome(
      {
        loading: false,
        schedule: scheduleWith([], 1),
      },
      noon,
    ).map((l) => stripAnsi(l));
    const todayIdx = lines.findIndex((l) => l.includes('Today'));
    const eventsIdx = lines.lastIndexOf('   Events');
    const warnIdx = lines.findIndex((l) => l.includes('Needs attention'));
    expect(warnIdx).toBeGreaterThan(todayIdx);
    expect(eventsIdx).toBeGreaterThan(warnIdx);
  });
});

describe('homeView.load()', () => {
  let dir: string;
  let prevStateHome: string | undefined;

  beforeEach(() => {
    process.env['NBTCA_ICON_MODE'] = 'unicode';
    resetIconCache();
    vi.clearAllMocks();
    calendarInRange.mockReturnValue([]);
    loadCalendarOrThrowMock.mockResolvedValue({
      inRange: calendarInRange,
      past: vi.fn().mockReturnValue([]),
      next: vi.fn().mockReturnValue([]),
      heatmap: vi.fn().mockReturnValue([]),
    });
    dir = mkdtempSync(join(tmpdir(), 'home-load-'));
    prevStateHome = process.env['XDG_STATE_HOME'];
    process.env['XDG_STATE_HOME'] = dir;
  });

  afterEach(() => {
    if (prevStateHome === undefined) delete process.env['XDG_STATE_HOME'];
    else process.env['XDG_STATE_HOME'] = prevStateHome;
    rmSync(dir, { recursive: true, force: true });
  });

  function fakeCtx(): AppContext {
    return {
      size: { rows: 24, cols: 80 },
      bodyRows: 19,
      rerender: vi.fn(),
      resetScroll: vi.fn(),
      runClassic: vi.fn(async (fn: () => Promise<void>) => {
        await fn();
      }),
      navigate: vi.fn(),
      quit: vi.fn(),
    };
  }

  function writeSetUpFixture(dir: string): void {
    mkdirSync(join(dir, 'nbtca'), { recursive: true });
    writeFileSync(
      join(dir, 'nbtca', 'current-term.json'),
      JSON.stringify({ termKey: FIXTURE_TERM_KEY, weekOneMonday: FIXTURE_WEEK_ONE }),
    );
    writeFileSync(
      join(dir, 'nbtca', `timetable-${FIXTURE_TERM_KEY}.json`),
      JSON.stringify({
        term: { academicYear: '2020', semester: '1' },
        meetings: [],
        unresolvedItems: [],
        periods: [],
        calendarDays: [],
        warnings: [],
        fetchedAt: `${FIXTURE_WEEK_ONE}T00:00:00Z`,
      }),
    );
  }

  it('fetches the calendar exactly once', async () => {
    writeSetUpFixture(dir);
    const ctx = fakeCtx();
    await homeView.load(ctx);
    expect(loadCalendarOrThrowMock).toHaveBeenCalledTimes(1);
  });

  it('shows the saved timetable synchronously, before the network call resolves', async () => {
    mkdirSync(join(dir, 'nbtca'), { recursive: true });
    writeFileSync(
      join(dir, 'nbtca', 'current-term.json'),
      JSON.stringify({ termKey: FIXTURE_TERM_KEY, weekOneMonday: FIXTURE_WEEK_ONE }),
    );
    writeFileSync(
      join(dir, 'nbtca', `timetable-${FIXTURE_TERM_KEY}.json`),
      JSON.stringify({
        term: { academicYear: '2020', semester: '1' },
        meetings: [
          {
            sourceId: null,
            courseName: 'Math',
            teacherNames: [],
            location: null,
            weekday: 1,
            startPeriod: 1,
            endPeriod: 1,
            weeks: [1],
            kind: 'regular',
          },
        ],
        unresolvedItems: [
          { kind: 'practice', itemIndex: 0, sourceFields: { kcmc: 'Fitness test' } },
        ],
        periods: [{ period: 1, label: null, start: '08:00', end: '08:45' }],
        calendarDays: [],
        warnings: [],
        fetchedAt: `${FIXTURE_WEEK_ONE}T00:00:00Z`,
      }),
    );
    let capturedSync = false;
    const ctx: AppContext = {
      size: { rows: 24, cols: 80 },
      bodyRows: 19,
      rerender: vi.fn(() => {
        if (!capturedSync) {
          capturedSync = true;
          const out = stripAnsi(homeView.render(ctx).join('\n'));
          expect(out).toContain('Needs attention');
          expect(out).toContain('Today');
        }
      }),
      resetScroll: vi.fn(),
      runClassic: vi.fn(async (fn: () => Promise<void>) => {
        await fn();
      }),
      navigate: vi.fn(),
      quit: vi.fn(),
    };
    await homeView.load(ctx);
    expect(capturedSync).toBe(true);
  });
});

describe('renderHome occasions', () => {
  it('names the solar term or festival in the Today heading', () => {
    const at = (iso: string) =>
      stripAnsi(
        renderHome(
          { schedule: scheduleWith(), eventLines: [], loading: false },
          new Date(`${iso}T12:00:00`),
        ).join('\n'),
      );
    expect(at('2026-11-22')).toContain('Minor Snow');
    expect(at('2026-09-25')).toContain('Mid-Autumn Festival');
    expect(at('2026-11-23')).not.toContain('Snow');
  });
});

describe('renderHome greetings', () => {
  const at = (date: Date) =>
    stripAnsi(
      renderHome({ schedule: scheduleWith(), eventLines: [], loading: false }, date, 40).join('\n'),
    );

  it('tells a late-night visitor to rest', () => {
    expect(at(new Date(2026, 10, 17, 2, 30))).toContain("It's late. Get some sleep.");
    expect(at(new Date(2026, 10, 17, 5, 0))).not.toContain("It's late");
  });

  it('marks the club anniversary through March', () => {
    expect(at(new Date(2027, 2, 18, 12))).toContain('NBTCA turns 25 this month.');
    expect(at(new Date(2027, 3, 1, 12))).not.toContain('NBTCA turns');
  });

  it('leaves greetings out of a short Home body', () => {
    const lines = renderHome(
      { schedule: scheduleWith(), eventLines: [], loading: false },
      new Date(2027, 2, 18, 2, 30),
      12,
    ).map(stripAnsi);
    expect(lines.join('\n')).not.toMatch(/It's late|NBTCA turns/);
  });
});

describe('Home status line and login action', () => {
  it('dates the day and places it in the term', () => {
    const line = homeStatusLine(
      { term: { week: 12 }, nextBreak: { title: 'Final exams', days: 40 } },
      new Date('2026-12-04T09:00:00+08:00'),
    );
    expect(line).toContain('Dec 4');
    expect(line).toContain('Week 12');
    expect(line).toContain('40 days until Final exams');
  });

  it('keeps the date alone when the school calendar is unknown', () => {
    expect(homeStatusLine({}, new Date('2026-12-04T09:00:00+08:00'))).not.toContain(glyph.sep());
  });

  it('shows the status above the panels only in tall windows', () => {
    const data = { schedule: null, term: { week: 3 }, eventLines: [], loading: false };
    expect(stripAnsi(renderHome(data, noon, 30, 80).join('\n'))).toContain('Week 3');
    expect(stripAnsi(renderHome(data, noon, 12, 80).join('\n'))).not.toContain('Week 3');
  });

  it('sends Enter to the Schedule login when there is no timetable', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nbtca-home-login-'));
    const previous = process.env['XDG_STATE_HOME'];
    process.env['XDG_STATE_HOME'] = dir;
    const navigate = vi.fn();
    const ctx = {
      navigate,
      rerender: vi.fn(),
      size: { rows: 24, cols: 80 },
      bodyRows: 19,
    } as unknown as AppContext;
    try {
      await homeView.load(ctx);
      homeView.handleKey('\r', ctx);
    } finally {
      if (previous === undefined) delete process.env['XDG_STATE_HOME'];
      else process.env['XDG_STATE_HOME'] = previous;
      rmSync(dir, { recursive: true, force: true });
    }
    expect(navigate).toHaveBeenCalledWith('schedule', { kind: 'login' });
  });
});

describe('renderHome agenda', () => {
  const event = (title: string, date: string, time: string): CalendarEvent => ({
    uid: title,
    title,
    location: null,
    description: null,
    start: campusDateTime(date, time),
    end: new Date(campusDateTime(date, time).getTime() + 3_600_000),
    isAllDay: false,
    recurring: false,
  });
  const agendaHome = (now: Date, events: CalendarEvent[], cols = 80) =>
    renderHome(
      {
        schedule: scheduleWith([
          { courseName: 'Math', startPeriod: 1, location: 'A101' },
          { courseName: 'Physics', startPeriod: 2, location: 'B202' },
        ]),
        calendar: {
          inRange: (start, end) => events.filter((e) => e.start >= start && e.start < end),
        },
        eventLines: [],
        loading: false,
      },
      now,
      19,
      cols,
    ).map(stripAnsi);
  const row = (lines: string[], text: string) => defined(lines.find((l) => l.includes(text)));

  it('lists what is left today in time order and leads with the next item', () => {
    const lines = agendaHome(noon, [event('Study group', '2026-07-15', '20:30')]);
    expect(lines.join('\n')).not.toContain('Math');
    expect(row(lines, 'Physics')).toMatch(/→ 14:00 {2}Physics .*B202 {3}in 2h 0m/);
    expect(row(lines, 'Study group')).toMatch(/20:30 .*Event$/);
    expect(lines.indexOf(row(lines, 'Physics'))).toBeLessThan(
      lines.indexOf(row(lines, 'Study group')),
    );
  });

  it('leads only with the class in progress', () => {
    const lines = agendaHome(campusDateTime('2026-07-15', '08:30'), []);
    expect(row(lines, 'Math')).toMatch(/→ .*70 min left/);
    expect(row(lines, 'Physics')).not.toContain('→');
    expect(row(lines, 'Physics')).toContain('in 5h 30m');
  });

  it('shows tomorrow under its own heading instead of an empty event list', () => {
    const lines = agendaHome(noon, [event('Hackathon', '2026-07-16', '19:00')]);
    expect(lines.indexOf(row(lines, 'Hackathon'))).toBe(lines.indexOf('   Tomorrow') + 1);
    expect(lines.join('\n')).not.toContain('No upcoming events');
  });

  it('lines up places across today and tomorrow', () => {
    const lines = agendaHome(noon, [
      { ...event('A much longer study group', '2026-07-16', '19:00'), location: 'C303' },
    ]);
    expect(row(lines, 'Physics').indexOf('B202')).toBe(row(lines, 'longer').indexOf('C303'));
  });

  it('fits twenty columns', () => {
    const lines = agendaHome(noon, [event('Study group', '2026-07-15', '20:30')], 20);
    expect(Math.max(...lines.map(visualWidth))).toBeLessThanOrEqual(20);
    expect(row(lines, 'Phy')).toContain('14:00');
  });
});

describe('Home year in review', () => {
  it('opens with y while it is in season', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: campusDateTime('2026-12-20', '12:00') });
    const dir = mkdtempSync(join(tmpdir(), 'nbtca-home-recap-'));
    vi.stubEnv('XDG_STATE_HOME', dir);
    mkdirSync(join(dir, 'nbtca'), { recursive: true });
    writeFileSync(
      join(dir, 'nbtca', 'current-term.json'),
      JSON.stringify({ termKey: '2026-3', weekOneMonday: '2026-09-14' }),
    );
    writeFileSync(
      join(dir, 'nbtca', 'timetable-2026-3.json'),
      JSON.stringify({
        ...scheduleWith().timetable,
        term: { academicYear: '2026', semester: '3' },
      }),
    );
    const navigate = vi.fn();
    const ctx = {
      navigate,
      rerender: vi.fn(),
      size: { rows: 24, cols: 80 },
      bodyRows: 19,
    } as unknown as AppContext;
    try {
      await homeView.load(ctx);
      homeView.handleKey('y', ctx);
      expect(homeView.shortcuts().map((shortcut) => shortcut.key)).toEqual(['y']);
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
    expect(navigate).toHaveBeenCalledWith('schedule', { kind: 'yearRecap' });
  });
});

describe('Home cursor', () => {
  const now = campusDateTime('2026-09-14', '09:00');
  const event = (uid: string, date: string): CalendarEvent => ({
    uid,
    title: uid,
    location: null,
    description: null,
    start: campusDateTime(date, '19:00'),
    end: campusDateTime(date, '20:00'),
    isAllDay: false,
    recurring: false,
  });
  const events = [event('Workshop', '2026-09-14'), event('Hackathon', '2026-09-20')];
  const navigate = vi.fn();
  const ctx = {
    navigate,
    rerender: vi.fn(),
    size: { rows: 24, cols: 80 },
    bodyRows: 19,
  } as unknown as AppContext;
  let dir: string;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'], now });
    dir = mkdtempSync(join(tmpdir(), 'nbtca-home-cursor-'));
    vi.stubEnv('XDG_STATE_HOME', dir);
    loadCalendarOrThrowMock.mockResolvedValue({
      inRange: (start: Date, end: Date) => events.filter((e) => e.start >= start && e.start < end),
    });
  });

  afterEach(() => {
    while (homeView.moveCursor(-1) !== undefined) homeView.render(ctx);
    vi.useRealTimers();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  function saveTimetable(): void {
    mkdirSync(join(dir, 'nbtca'), { recursive: true });
    writeFileSync(
      join(dir, 'nbtca', 'current-term.json'),
      JSON.stringify({ termKey: '2026-3', weekOneMonday: '2026-09-14' }),
    );
    const { timetable } = scheduleWith([
      { courseName: 'Math', startPeriod: 1 },
      { courseName: 'Physics', startPeriod: 2 },
    ]);
    writeFileSync(
      join(dir, 'nbtca', 'timetable-2026-3.json'),
      JSON.stringify({
        ...timetable,
        meetings: timetable.meetings.map((meeting) => ({ ...meeting, weekday: 1 })),
      }),
    );
  }

  const selected = (): string =>
    homeView
      .render(ctx)
      .map(stripAnsi)
      .filter((line) => line.includes('→'))
      .join('\n');

  it('starts on the class in progress and opens that slot', async () => {
    saveTimetable();
    await homeView.load(ctx);
    expect(selected()).toContain('Math');
    homeView.handleKey('\r', ctx);
    expect(navigate).toHaveBeenCalledWith(
      'schedule',
      {
        kind: 'class',
        meeting: expect.objectContaining({ courseName: 'Math', startPeriod: 1 }) as unknown,
      },
      { returnHere: true },
    );
  });

  it('moves through classes and events, reports each line, and stops at the ends', async () => {
    saveTimetable();
    await homeView.load(ctx);
    const lineOf = (text: string) =>
      homeView
        .render(ctx)
        .map(stripAnsi)
        .findIndex((line) => line.includes(text));
    expect(homeView.moveCursor(1)).toBe(lineOf('Physics'));
    expect(selected()).toContain('Physics');
    expect(homeView.moveCursor(1)).toBe(lineOf('Workshop'));
    expect(selected()).toContain('Workshop');
    expect(homeView.moveCursor(1)).toBe(lineOf('Hackathon'));
    expect(selected()).toContain('Hackathon');
    expect(homeView.moveCursor(1)).toBeUndefined();

    homeView.handleKey('\r', ctx);
    expect(navigate).toHaveBeenCalledWith(
      'events',
      {
        kind: 'event',
        uid: 'Hackathon',
        start: campusDateTime('2026-09-20', '19:00').getTime(),
      },
      { returnHere: true },
    );
  });

  it('goes back to the leading class when the selected one is over', async () => {
    saveTimetable();
    await homeView.load(ctx);
    homeView.render(ctx);
    homeView.moveCursor(1);
    expect(selected()).toContain('Physics');
    vi.setSystemTime(campusDateTime('2026-09-14', '16:00'));
    expect(selected()).toContain('Workshop');
  });

  it('leaves Enter to the login until an event is selected', async () => {
    await homeView.load(ctx);
    expect(selected()).toBe('');
    homeView.handleKey('\r', ctx);
    expect(navigate).toHaveBeenLastCalledWith('schedule', { kind: 'login' });

    homeView.moveCursor(1);
    expect(selected()).toContain('Workshop');
    homeView.handleKey('\r', ctx);
    expect(navigate).toHaveBeenLastCalledWith(
      'events',
      expect.objectContaining({ uid: 'Workshop' }),
      { returnHere: true },
    );

    homeView.moveCursor(-1);
    expect(selected()).toBe('');
  });
});
