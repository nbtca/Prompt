import { describe, it, expect, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { SessionExpiredError } from '../../auth/errors.js';
import { campusDateTime } from '@nbtca/nbtcal/timetable';
import type * as NbtcalModule from '@nbtca/nbtcal';
import type * as TimetableModule from '@nbtca/nbtcal/timetable';
import type * as NbtAuthModule from '../../auth/nbt-auth.js';
import type * as ScheduleStoreModule from '../../features/schedule-store.js';
import type * as CalendarModule from '../../features/calendar.js';
import type * as StudentTimetableModule from '../../features/student-timetable.js';

const sessionStoreClear = vi.fn();
const sessionStoreLoad = vi.fn();
const sessionStoreSave = vi.fn();
const restoreNbtSessionMock = vi.fn();
const loginWithStudentPasswordMock = vi.fn();
const sessionClose = vi.fn();
const setVimKeysActiveMock = vi.hoisted(() => vi.fn());
const currentAcademicWindowMock = vi.hoisted(() => vi.fn().mockReturnValue(null));
const inferWeekOneMondayMock = vi.hoisted(() => vi.fn().mockReturnValue(null));
const isAcademicBreakEventMock = vi.hoisted(() => vi.fn().mockReturnValue(false));

vi.mock('@nbtca/nbtcal', async (importOriginal) => {
  const actual = await importOriginal<typeof NbtcalModule>();
  return {
    ...actual,
    currentAcademicWindow: currentAcademicWindowMock,
    inferWeekOneMonday: inferWeekOneMondayMock,
    isAcademicBreakEvent: isAcademicBreakEventMock,
  };
});

vi.mock('../../core/vim-keys.js', () => ({
  setVimKeysActive: setVimKeysActiveMock,
}));

vi.mock('../../auth/session-store.js', () => ({
  createSessionStore: () => ({
    filePath: '/tmp/fake-session.json',
    load: sessionStoreLoad,
    save: sessionStoreSave,
    clear: sessionStoreClear,
  }),
}));

vi.mock('../../auth/nbt-auth.js', async (importOriginal) => {
  const actual = await importOriginal<typeof NbtAuthModule>();
  return {
    ...actual,
    restoreNbtSession: restoreNbtSessionMock,
    loginWithStudentPassword: loginWithStudentPasswordMock,
  };
});

const listTerms = vi.fn();
const fetchTerm = vi.fn();
vi.mock('@nbtca/nbtcal/timetable', async (importOriginal) => {
  const actual = await importOriginal<typeof TimetableModule>();
  return {
    ...actual,
    createNbtTimetableClient: () => ({ listTerms, fetchTerm }),
  };
});

const writePrivateIcsMock = vi.hoisted(() => vi.fn());
vi.mock('../../features/student-timetable.js', async (importOriginal) => ({
  ...(await importOriginal<typeof StudentTimetableModule>()),
  writePrivateIcs: writePrivateIcsMock,
}));

const loadWeekOneMock = vi.fn();
const saveWeekOneMock = vi.fn();
const saveTimetableCacheMock = vi.fn();
const saveCurrentPointerMock = vi.fn();

vi.mock('../../features/schedule-store.js', async (importOriginal) => {
  const actual = await importOriginal<typeof ScheduleStoreModule>();
  return {
    ...actual,
    loadCurrentPointer: vi.fn().mockReturnValue(null),
    loadTimetableCache: vi.fn().mockReturnValue(null),
    loadWeekOne: loadWeekOneMock,
    saveWeekOne: saveWeekOneMock,
    saveTimetableCache: saveTimetableCacheMock,
    saveCurrentPointer: saveCurrentPointerMock,
  };
});

const calendarUpcoming = vi.fn().mockReturnValue([]);
const calendarInRange = vi.fn().mockReturnValue([]);
vi.mock('../../features/calendar.js', async (importOriginal) => {
  const actual = await importOriginal<typeof CalendarModule>();
  return {
    ...actual,
    loadSchoolCalendarOrCache: vi.fn().mockResolvedValue({
      calendar: {
        upcoming: calendarUpcoming,
        past: vi.fn().mockReturnValue([]),
        next: vi.fn().mockReturnValue([]),
        inRange: calendarInRange,
        heatmap: vi.fn().mockReturnValue([]),
      },
      stale: false,
    }),
  };
});

const { scheduleView } = await import('./schedule.js');
const { setLanguage } = await import('../../i18n/index.js');
const { resetIconCache } = await import('../../core/icons.js');
const { stripAnsi, visualWidth } = await import('../../core/text.js');
const { loadCurrentPointer, loadTimetableCache } = await import('../../features/schedule-store.js');
const { t } = await import('../../i18n/index.js');
import type { AppContext } from '../view.js';
import type { AcademicTerm, Timetable } from '@nbtca/nbtcal/timetable';

beforeAll(() => {
  setLanguage('en');
  process.env['NBTCA_ICON_MODE'] = 'unicode';
  resetIconCache();
});

beforeEach(() => {
  vi.clearAllMocks();
  restoreNbtSessionMock.mockResolvedValue({
    timetableTransport: {},
    snapshot: vi.fn(),
    close: sessionClose,
  });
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

describe('scheduleView', () => {
  it('has the expected id and title', () => {
    expect(scheduleView.id).toBe('schedule');
    expect(typeof scheduleView.title).toBe('string');
  });

  it('render() never throws before load() has run', () => {
    const ctx = fakeCtx();
    expect(() => scheduleView.render(ctx)).not.toThrow();
  });

  it('render() output is non-empty text', () => {
    const ctx = fakeCtx();
    const out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out.trim().length).toBeGreaterThan(0);
  });

  it('capturesInput() returns a boolean and does not throw', () => {
    expect(typeof scheduleView.capturesInput()).toBe('boolean');
  });

  it('handleBack() returns false when there is nothing to step back from', () => {
    expect(scheduleView.handleBack(fakeCtx())).toBe(false);
  });

  it('does not offer move or open actions while loading', () => {
    const hint = stripAnsi(scheduleView.footerHint(5, 80) ?? '');
    expect(hint).toContain('1-5');
    expect(hint).not.toContain(t().menu.hintMove);
    expect(hint).not.toContain(t().menu.hintOpen);
  });
});

describe('scheduleView.load() with an expired session', () => {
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

  it('routes to the login field (not a dead-end error) and clears the stale session, when launching with no cache', async () => {
    vi.mocked(loadCurrentPointer).mockReturnValue(null);
    sessionStoreLoad.mockReturnValue({
      version: 1,
      provider: 'nbt-webvpn',
      jar: { cookies: [] },
      authenticatedAt: '2026-01-01T00:00:00Z',
      validatedAt: '2026-01-01T00:00:00Z',
    });
    listTerms.mockRejectedValue(new SessionExpiredError());

    const ctx = fakeCtx();
    await scheduleView.load(ctx);

    expect(sessionStoreClear).toHaveBeenCalled();
    expect(scheduleView.capturesInput()).toBe(true);
    const out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out).toContain(t().timetable.studentId);
  });

  it('keeps an already-shown cached hub on screen when a background session refresh fails', async () => {
    vi.mocked(loadCurrentPointer).mockReturnValue({
      termKey: '2026-3',
      weekOneMonday: '2026-09-07',
    });
    vi.mocked(loadTimetableCache).mockReturnValue({
      term: { academicYear: '2026', semester: '3' },
      meetings: [],
      periods: [],
      calendarDays: [],
      warnings: [],
      unresolvedItems: [],
      fetchedAt: new Date('2026-09-07T00:00:00Z'),
    });
    sessionStoreLoad.mockReturnValue({
      version: 1,
      provider: 'nbt-webvpn',
      jar: { cookies: [] },
      authenticatedAt: '2026-01-01T00:00:00Z',
      validatedAt: '2026-01-01T00:00:00Z',
    });
    listTerms.mockRejectedValue(new SessionExpiredError());

    const ctx = fakeCtx();
    await scheduleView.load(ctx);

    expect(sessionStoreClear).toHaveBeenCalled();
    expect(scheduleView.capturesInput()).toBe(false);
    const out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out).toContain(`[m] ${t().timetable.hubMore}`); // the hub's always-present anchor
  });

  it('does not offer move or open actions on an error screen', async () => {
    vi.mocked(loadCurrentPointer).mockReturnValue(null);
    sessionStoreLoad.mockReturnValue({
      version: 1,
      provider: 'nbt-webvpn',
      jar: { cookies: [] },
      authenticatedAt: '2026-01-01T00:00:00Z',
      validatedAt: '2026-01-01T00:00:00Z',
    });
    listTerms.mockRejectedValue(new Error('Broke'));

    await scheduleView.load(fakeCtx());

    const hint = stripAnsi(scheduleView.footerHint(5, 80) ?? '');
    expect(hint).toContain('1-5');
    expect(hint).not.toContain(t().menu.hintMove);
    expect(hint).not.toContain(t().menu.hintOpen);
  });
});

describe('scheduleView.load() with no session — public view', () => {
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

  it('shows the public view (not a login prompt) when there is no persisted session', async () => {
    vi.mocked(loadCurrentPointer).mockReturnValue(null);
    sessionStoreLoad.mockReturnValue(null);

    const ctx = fakeCtx();
    await scheduleView.load(ctx);

    expect(scheduleView.capturesInput()).toBe(false);
    const out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out).toContain(t().timetable.publicLoginAction);
    expect(out).not.toContain(t().timetable.studentId);
  });

  it('lists the exam and grade keys of the public menu in help', async () => {
    vi.mocked(loadCurrentPointer).mockReturnValue(null);
    sessionStoreLoad.mockReturnValue(null);

    await scheduleView.load(fakeCtx());

    expect(scheduleView.shortcuts()).toEqual([
      { key: 'a', label: t().records.exams },
      { key: 'c', label: t().records.grades },
    ]);
  });

  it('derives the public academic window through nbtcal', async () => {
    vi.mocked(loadCurrentPointer).mockReturnValue(null);
    sessionStoreLoad.mockReturnValue(null);
    calendarInRange.mockReturnValue([]);

    await scheduleView.load(fakeCtx());

    expect(currentAcademicWindowMock).toHaveBeenCalledWith([], expect.any(Date));
  });

  it('restores Vim keys when Esc leaves the student ID field', async () => {
    vi.mocked(loadCurrentPointer).mockReturnValue(null);
    sessionStoreLoad.mockReturnValue(null);
    const ctx = fakeCtx();
    await scheduleView.load(ctx);

    scheduleView.handleKey('\r', ctx);
    expect(scheduleView.capturesInput()).toBe(true);
    expect(setVimKeysActiveMock).toHaveBeenLastCalledWith(false);
    expect(visualWidth(scheduleView.footerHint(5, 20) ?? '')).toBeLessThanOrEqual(17);

    expect(scheduleView.handleBack(ctx)).toBe(true);
    expect(scheduleView.capturesInput()).toBe(false);
    expect(setVimKeysActiveMock).toHaveBeenLastCalledWith(true);
  });

  it('steps from password to student ID before leaving login', async () => {
    vi.mocked(loadCurrentPointer).mockReturnValue(null);
    sessionStoreLoad.mockReturnValue(null);
    const ctx = fakeCtx();
    await scheduleView.load(ctx);

    scheduleView.handleKey('\r', ctx);
    scheduleView.handleKey('20260001', ctx);
    scheduleView.handleKey('\r', ctx);

    expect(scheduleView.handleBack(ctx)).toBe(true);
    expect(scheduleView.capturesInput()).toBe(true);
    expect(stripAnsi(scheduleView.render(ctx).join('\n'))).toContain(t().timetable.studentId);

    expect(scheduleView.handleBack(ctx)).toBe(true);
    expect(scheduleView.capturesInput()).toBe(false);
    expect(setVimKeysActiveMock).toHaveBeenLastCalledWith(true);
  });
});

describe('scheduleView — hub navigation', () => {
  // These render the week around "today"; unpinned they go empty once the wall
  // clock leaves the fixture's week one.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(campusDateTime('2026-09-07', '09:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function fakeCtx(): AppContext {
    return {
      size: { rows: 24, cols: 80 },
      bodyRows: 40,
      rerender: vi.fn(),
      resetScroll: vi.fn(),
      runClassic: vi.fn(async (fn: () => Promise<void>) => {
        await fn();
      }),
      navigate: vi.fn(),
      quit: vi.fn(),
    };
  }

  async function loadIntoHub(timetable?: Partial<Timetable>): Promise<AppContext> {
    vi.mocked(loadCurrentPointer).mockReturnValue({
      termKey: '2026-3',
      weekOneMonday: '2026-09-07',
    });
    vi.mocked(loadTimetableCache).mockReturnValue({
      term: { academicYear: '2026', semester: '3' },
      meetings: [],
      periods: [{ period: 1, label: null, start: '08:00', end: '08:45' }],
      calendarDays: [],
      warnings: [],
      unresolvedItems: [],
      fetchedAt: new Date('2026-09-07T00:00:00Z'),
      ...timetable,
    });
    sessionStoreLoad.mockReturnValue({
      version: 1,
      provider: 'nbt-webvpn',
      jar: { cookies: [] },
      authenticatedAt: '2026-01-01T00:00:00Z',
      validatedAt: '2026-01-01T00:00:00Z',
    });
    listTerms.mockRejectedValue(new SessionExpiredError());
    const ctx = fakeCtx();
    await scheduleView.load(ctx);
    return ctx;
  }

  it('navigates into termDensity mode via the "t" shortcut and back to the hub on Esc', async () => {
    const ctx = await loadIntoHub();
    scheduleView.handleKey('t', ctx);
    let out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out).toContain(t().timetable.termDensityTitle);

    expect(scheduleView.handleBack(ctx)).toBe(true);
    out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out).toContain(`[m] ${t().timetable.hubMore}`);
  });

  it('navigates into the standalone week grid via the "w" shortcut and back to the hub on any key', async () => {
    const ctx = await loadIntoHub();
    scheduleView.handleKey('w', ctx);
    let out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out).toContain(t().timetable.hubWeek);

    scheduleView.handleKey('z', ctx); // any key returns
    out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out).toContain(`[m] ${t().timetable.hubMore}`);
  });

  it('turns to the next week past Sunday, back past Monday, and home with "t"', async () => {
    const ctx = await loadIntoHub({
      meetings: [
        {
          sourceId: null,
          courseName: 'Week two only',
          teacherNames: [],
          location: null,
          weekday: 1,
          startPeriod: 1,
          endPeriod: 1,
          weeks: [2],
          kind: 'regular',
        },
      ],
    });
    const view = () => stripAnsi(scheduleView.render(ctx).join('\n'));
    scheduleView.handleKey('w', ctx);
    expect(view()).not.toContain('Week two only');
    for (let day = 1; day <= 7; day++) scheduleView.handleKey('\x1b[C', ctx);
    expect(view()).toContain(t().timetable.weekNext);
    expect(view()).toContain('[Week two');
    for (const day of ['Mon 9/14', 'Tue 9/15', 'Sun 9/20']) expect(view()).toContain(day);
    scheduleView.handleKey('\x1b[D', ctx);
    expect(view()).toContain(t().timetable.hubWeek);
    scheduleView.handleKey('\x1b[C', ctx);
    scheduleView.handleKey('t', ctx);
    expect(view()).toContain(t().timetable.hubWeek);
    expect(view()).not.toContain('Week two only');
  });

  it('stays in the week grid when Enter lands on an empty cell', async () => {
    const ctx = await loadIntoHub();
    scheduleView.handleKey('w', ctx);
    scheduleView.handleKey('\r', ctx);
    const out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out).toContain(t().timetable.hubWeek);
    expect(out).not.toContain(`[m] ${t().timetable.hubMore}`);
  });

  it('opens a meeting detail card on Enter when the cursor cell has a class, and returns to the hub on any key', async () => {
    const ctx = await loadIntoHub({
      meetings: [
        {
          sourceId: null,
          courseName: 'Math',
          teacherNames: ['Dr Li'],
          location: 'Room 201',
          weekday: 1,
          startPeriod: 1,
          endPeriod: 1,
          weeks: [1],
          kind: 'regular',
        },
      ],
    });
    for (let i = 0; i < 7; i++) scheduleView.handleKey('\x1b[D', ctx);
    scheduleView.handleKey('\r', ctx);
    const out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out).toContain('Math');
    expect(out).toContain('Room 201');

    scheduleView.handleKey('z', ctx);
    const back = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(back).toContain(`[m] ${t().timetable.hubMore}`);
  });

  it('does not open a detail card on Enter when the cursor cell is empty', async () => {
    const ctx = await loadIntoHub();
    scheduleView.handleKey('\r', ctx);
    const out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out).toContain(`[m] ${t().timetable.hubMore}`); // stayed on hub, not meetingDetail
  });

  it('moves the grid cursor right with ArrowRight and does not wrap past Sunday', async () => {
    const ctx = await loadIntoHub();
    for (let i = 0; i < 10; i++) scheduleView.handleKey('\x1b[C', ctx);
    scheduleView.handleKey('\r', ctx);
    const out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out).toContain(`[m] ${t().timetable.hubMore}`);
  });

  it('starts on the next class, and the arrows go from class to class across free days', async () => {
    const cls = (courseName: string, weekday: 1 | 4, period: number) => ({
      sourceId: null,
      courseName,
      teacherNames: [],
      location: null,
      weekday,
      startPeriod: period,
      endPeriod: period,
      weeks: [1],
      kind: 'regular' as const,
    });
    vi.useFakeTimers({ now: new Date('2026-09-07T09:00:00+08:00'), toFake: ['Date'] });
    try {
      const ctx = await loadIntoHub({
        periods: [
          { period: 1, label: null, start: '08:00', end: '08:45' },
          { period: 2, label: null, start: '08:55', end: '09:40' },
          { period: 5, label: null, start: '13:30', end: '14:15' },
        ],
        meetings: [cls('Early', 1, 1), cls('Ongoing', 1, 2), cls('Late', 4, 5)],
      });
      const opened = (): string => {
        scheduleView.handleKey('\r', ctx);
        const page = scheduleView.page();
        scheduleView.handleBack(ctx);
        return page;
      };
      expect(opened()).toBe('meetingDetail|Ongoing');
      scheduleView.handleKey('\x1b[B', ctx);
      expect(opened()).toBe('meetingDetail|Late');
      scheduleView.handleKey('\x1b[A', ctx);
      scheduleView.handleKey('\x1b[A', ctx);
      expect(opened()).toBe('meetingDetail|Early');
    } finally {
      vi.useRealTimers();
    }
  });

  it('lists the occasional actions behind "m", and runs them by Enter or by their key', async () => {
    const ctx = await loadIntoHub();
    scheduleView.handleKey('m', ctx);
    const out = stripAnsi(scheduleView.render(ctx).join('\n'));
    expect(out).toContain(t().timetable.hubSwitchTerm);
    expect(out).toContain(t().timetable.hubExport);
    expect(out).toContain(t().timetable.hubLogout);

    scheduleView.handleKey('t', ctx);
    expect(scheduleView.page()).toBe('termDensity|');
    expect(scheduleView.handleBack(ctx)).toBe(true);

    scheduleView.handleKey('m', ctx);
    scheduleView.handleKey('\x1b[B', ctx);
    scheduleView.handleKey('\x1b[B', ctx);
    scheduleView.handleKey('\r', ctx);
    expect(scheduleView.page()).toBe('termDensity|');
    expect(scheduleView.handleBack(ctx)).toBe(true);
    expect(scheduleView.page()).toBe('hub|');
  });

  it('goes back from the list of occasional actions without running one', async () => {
    const ctx = await loadIntoHub();
    scheduleView.handleKey('m', ctx);
    expect(scheduleView.handleBack(ctx)).toBe(true);
    expect(scheduleView.page()).toBe('hub|');
  });

  it('logs out via the "x" shortcut', async () => {
    const ctx = await loadIntoHub();
    scheduleView.handleKey('x', ctx);
    expect(sessionStoreClear).toHaveBeenCalled();
  });

  describe('footerHint — drill-down screens do not promise "move · open"', () => {
    it('termDensity mode drops move/open but keeps the tab-switch and quit hints', async () => {
      const ctx = await loadIntoHub();
      scheduleView.handleKey('t', ctx);
      const hint = scheduleView.footerHint(5, 80);
      expect(hint).toBeDefined();
      expect(hint).not.toContain(t().menu.hintMove);
      expect(hint).not.toContain(t().menu.hintOpen);
      expect(hint).toContain('1-5');
      expect(hint).toContain(t().menu.hintQuit);
    });

    it('unresolved mode drops move/open but keeps the tab-switch and quit hints', async () => {
      const ctx = await loadIntoHub({
        unresolvedItems: [
          { kind: 'practice', itemIndex: 0, sourceFields: { kcmc: 'Fitness test' } },
        ],
      });
      scheduleView.handleKey('u', ctx);
      const hint = scheduleView.footerHint(5, 80);
      expect(hint).not.toContain(t().menu.hintMove);
      expect(hint).not.toContain(t().menu.hintOpen);
      expect(hint).toContain(t().menu.hintQuit);
    });

    it('meetingDetail mode drops move/open but keeps the tab-switch and quit hints', async () => {
      const ctx = await loadIntoHub({
        meetings: [
          {
            sourceId: null,
            courseName: 'Math',
            teacherNames: ['Dr Li'],
            location: 'Room 201',
            weekday: 1,
            startPeriod: 1,
            endPeriod: 1,
            weeks: [1],
            kind: 'regular',
          },
        ],
      });
      for (let i = 0; i < 7; i++) scheduleView.handleKey('\x1b[D', ctx);
      scheduleView.handleKey('\r', ctx);
      const hint = scheduleView.footerHint(5, 80);
      expect(hint).not.toContain(t().menu.hintMove);
      expect(hint).not.toContain(t().menu.hintOpen);
    });

    it.each(['hub', 'week'])(
      'the %s footer names what the arrows and Enter do instead of "move · open"',
      async (mode) => {
        const ctx = await loadIntoHub();
        if (mode === 'week') scheduleView.handleKey('w', ctx);
        const hint = stripAnsi(scheduleView.footerHint(5, 100) ?? '');
        expect(hint).toContain(`← → ${t().timetable.footerDay}`);
        expect(hint).toContain(t().timetable.footerClass);
        expect(hint).toContain(t().timetable.footerDetail);
        expect(hint).not.toContain(t().menu.hintMove);
        expect(hint).not.toContain(t().menu.hintOpen);
      },
    );
  });

  it('labels Esc in the hub footer when the row has room', async () => {
    await loadIntoHub();
    const hint = stripAnsi(scheduleView.footerHint(5, 120) ?? '');
    expect(hint).toContain(`Esc ${t().menu.hintBack}`);
    expect(hint).toContain('⏎');
  });

  it('reports an export on one status line and keeps the hub', async () => {
    const ctx = await loadIntoHub();
    scheduleView.handleKey('e', ctx);
    const lines = scheduleView.render(ctx).map(stripAnsi);
    const status = lines.filter((line) => line.includes('Saved: '));

    expect(writePrivateIcsMock).toHaveBeenCalledWith('timetable-2026-3.ics', expect.any(String));
    expect(status).toHaveLength(1);
    expect(status[0]).toMatch(/timetable-2026-3\.ics$/);
    expect(lines.join('\n')).toContain(`[m] ${t().timetable.hubMore}`);
  });

  it('lists the day-switching arrows in the ? key list', async () => {
    await loadIntoHub();
    const keys = scheduleView.shortcuts();
    expect(keys).toContainEqual({ key: '← →', label: t().timetable.helpSwitchDay });
    expect(keys.map((shortcut) => shortcut.key)).toContain('w');
  });

  describe('[s] term switch without a school session', () => {
    it('explains that switching terms needs a login and offers it', async () => {
      const ctx = await loadIntoHub();
      scheduleView.handleKey('s', ctx);
      const out = stripAnsi(scheduleView.render(ctx).join('\n'));
      expect(out).toContain(t().timetable.termPickerNeedsLogin);
      expect(out).toContain(t().timetable.termPickerLoginAction);
      expect(out).toContain(t().common.back);
    });

    it('goes to the student ID field when the login option is chosen', async () => {
      const ctx = await loadIntoHub();
      scheduleView.handleKey('s', ctx);
      scheduleView.handleKey('\r', ctx);
      expect(scheduleView.capturesInput()).toBe(true);
      expect(stripAnsi(scheduleView.render(ctx).join('\n'))).toContain(t().timetable.studentId);
    });
  });

  describe('short/narrow terminal — inline grid falls back to the single-day view', () => {
    const busyPeriods = Array.from({ length: 12 }, (_, i) => ({
      period: i + 1,
      label: null,
      start: `${String(8 + i).padStart(2, '0')}:00`,
      end: `${String(8 + i).padStart(2, '0')}:45`,
    }));
    const busyMeetings = [
      {
        sourceId: null,
        courseName: 'Math',
        teacherNames: ['Dr Li'],
        location: 'Room 201',
        weekday: 1,
        startPeriod: 1,
        endPeriod: 1,
        weeks: [1],
        kind: 'regular',
      },
    ] satisfies Timetable['meetings'];

    async function loadIntoShortHub(): Promise<AppContext> {
      const ctx = await loadIntoHub({ periods: busyPeriods, meetings: busyMeetings });
      ctx.bodyRows = 12;
      return ctx;
    }

    it('confirms the single-day view (not the grid) is what actually rendered', async () => {
      const ctx = await loadIntoShortHub();
      const out = stripAnsi(scheduleView.render(ctx).join('\n'));
      expect(out).not.toContain('19:00'); // the grid's own period-12 row label -- absent when the day view is shown
      expect(out).toContain('Room 201'); // the single-day view's own location column
    });

    it('opens a meeting-detail card on Enter in the single-day view, same as in the grid', async () => {
      const ctx = await loadIntoShortHub();
      for (let i = 0; i < 7; i++) scheduleView.handleKey('\x1b[D', ctx);
      scheduleView.handleKey('\r', ctx);
      const out = stripAnsi(scheduleView.render(ctx).join('\n'));
      expect(out).toContain('Math');
      expect(out).toContain('Room 201');
    });

    it('does not crash on arrow-key navigation in the single-day view', async () => {
      const ctx = await loadIntoShortHub();
      expect(() => {
        scheduleView.handleKey('\x1b[D', ctx);
        scheduleView.handleKey('\x1b[A', ctx);
        scheduleView.handleKey('\x1b[B', ctx);
      }).not.toThrow();
      const out = stripAnsi(scheduleView.render(ctx).join('\n'));
      expect(out).toContain(`[m] ${t().timetable.hubMore}`); // stayed on hub
    });

    it('still reaches the standalone full-grid mode via the "w" shortcut even when the inline single-day view is showing', async () => {
      const ctx = await loadIntoShortHub();
      scheduleView.handleKey('w', ctx);
      const out = stripAnsi(scheduleView.render(ctx).join('\n'));
      expect(out).toContain(t().timetable.hubWeek); // standalone full-screen week mode
    });

    it.each([
      [80, 19],
      [40, 7],
    ])('shows every weekday on "w" at %i columns and %i rows', async (cols, rows) => {
      const ctx = await loadIntoShortHub();
      ctx.size = { rows: rows + 5, cols };
      ctx.bodyRows = rows;
      scheduleView.handleKey('w', ctx);
      const lines = scheduleView.render(ctx).map(stripAnsi);
      expect(lines.length).toBeLessThanOrEqual(rows);
      for (const label of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
        expect(lines.join('\n')).toContain(label);
      }
      expect(lines.join('\n')).toContain('Math');
      expect(lines.join('\n')).not.toContain(t().timetable.weekTooSmall);
    });

    it('says the window is too small when not even a line per day fits', async () => {
      const ctx = await loadIntoShortHub();
      ctx.size = { rows: 9, cols: 40 };
      ctx.bodyRows = 4;
      scheduleView.handleKey('w', ctx);
      const out = stripAnsi(scheduleView.render(ctx).join('')).replace(/\s/g, '');
      expect(out).toContain(t().timetable.weekTooSmall.replace(/\s/g, ''));
    });
  });
});

describe('scheduleView lifecycle', () => {
  const persisted = {
    version: 1 as const,
    provider: 'nbt-webvpn' as const,
    jar: { cookies: [] },
    authenticatedAt: '2026-01-01T00:00:00Z',
    validatedAt: '2026-01-01T00:00:00Z',
  };
  const term: AcademicTerm = {
    academicYear: '2026',
    academicYearLabel: '2026-2027',
    semester: '3',
    semesterLabel: '1',
    current: true,
  };
  const timetable: Timetable = {
    term,
    meetings: [],
    periods: [],
    calendarDays: [],
    warnings: [],
    unresolvedItems: [],
    fetchedAt: new Date('2026-09-07T00:00:00Z'),
  };

  function deferred<T>(): {
    promise: Promise<T>;
    resolve(value: T): void;
    reject(error: unknown): void;
  } {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((resolvePromise, rejectPromise) => {
      resolve = resolvePromise;
      reject = rejectPromise;
    });
    return { promise, resolve, reject };
  }

  function abortableCtx(controller: AbortController) {
    const rerender = vi.fn();
    const ctx: AppContext = {
      size: { rows: 24, cols: 80 },
      bodyRows: 19,
      signal: controller.signal,
      rerender,
      resetScroll: vi.fn(),
      runClassic: vi.fn(async (fn: () => Promise<void>) => {
        await fn();
      }),
      navigate: vi.fn(),
      quit: vi.fn(),
    };
    return { ctx, rerender };
  }

  function preparePersistedSession(): void {
    vi.mocked(loadCurrentPointer).mockReturnValue(null);
    vi.mocked(loadTimetableCache).mockReturnValue(null);
    sessionStoreLoad.mockReturnValue(persisted);
    loadWeekOneMock.mockReturnValue('2026-09-07');
  }

  it('aborts listTerms without late state or session writes', async () => {
    preparePersistedSession();
    const pendingTerms = deferred<AcademicTerm[]>();
    listTerms.mockImplementationOnce(() => pendingTerms.promise);
    const controller = new AbortController();
    const { ctx, rerender } = abortableCtx(controller);
    const loading = scheduleView.load(ctx);
    await vi.waitFor(() => {
      expect(listTerms).toHaveBeenCalledWith({ signal: controller.signal });
    });
    const rendersBeforeAbort = rerender.mock.calls.length;

    controller.abort();
    const disposing = scheduleView.dispose();
    pendingTerms.reject(new DOMException('Aborted', 'AbortError'));
    await Promise.allSettled([loading, disposing]);

    expect(sessionStoreSave).not.toHaveBeenCalled();
    expect(saveTimetableCacheMock).not.toHaveBeenCalled();
    expect(saveCurrentPointerMock).not.toHaveBeenCalled();
    expect(rerender).toHaveBeenCalledTimes(rendersBeforeAbort);
    expect(sessionClose).toHaveBeenCalledOnce();
  });

  it('invalidates a pending refresh when the cached hub logs out', async () => {
    preparePersistedSession();
    vi.mocked(loadCurrentPointer).mockReturnValue({
      termKey: '2026-3',
      weekOneMonday: '2026-09-07',
    });
    vi.mocked(loadTimetableCache).mockReturnValue(timetable);
    const pendingTerms = deferred<AcademicTerm[]>();
    listTerms.mockImplementationOnce(() => pendingTerms.promise);
    const controller = new AbortController();
    const { ctx } = abortableCtx(controller);
    const loading = scheduleView.load(ctx);
    await vi.waitFor(() => {
      expect(listTerms).toHaveBeenCalledWith({ signal: controller.signal });
    });

    scheduleView.handleKey('x', ctx);
    pendingTerms.resolve([term]);
    await loading;
    await vi.waitFor(() => {
      expect(sessionClose).toHaveBeenCalledOnce();
    });

    expect(sessionStoreClear).toHaveBeenCalledOnce();
    expect(fetchTerm).not.toHaveBeenCalled();
    expect(sessionStoreSave).not.toHaveBeenCalled();
    expect(saveTimetableCacheMock).not.toHaveBeenCalled();
    expect(saveCurrentPointerMock).not.toHaveBeenCalled();
  });

  it('does not persist a timetable that resolves after fetchTerm was aborted', async () => {
    preparePersistedSession();
    listTerms.mockResolvedValueOnce([term]);
    const pendingTimetable = deferred<Timetable>();
    fetchTerm.mockImplementationOnce(() => pendingTimetable.promise);
    const controller = new AbortController();
    const { ctx, rerender } = abortableCtx(controller);
    const loading = scheduleView.load(ctx);
    await vi.waitFor(() => {
      expect(fetchTerm).toHaveBeenCalledWith(term, { signal: controller.signal });
    });
    const rendersBeforeAbort = rerender.mock.calls.length;

    controller.abort();
    const disposing = scheduleView.dispose();
    pendingTimetable.resolve(timetable);
    await Promise.allSettled([loading, disposing]);

    expect(saveTimetableCacheMock).not.toHaveBeenCalled();
    expect(saveCurrentPointerMock).not.toHaveBeenCalled();
    expect(rerender).toHaveBeenCalledTimes(rendersBeforeAbort);
    expect(sessionClose).toHaveBeenCalledOnce();
  });

  describe('refreshing behind a saved timetable', () => {
    const meeting = {
      sourceId: null,
      courseName: 'Graph Theory',
      teacherNames: ['Ada'],
      location: 'A101',
      weekday: 1 as const,
      startPeriod: 1,
      endPeriod: 1,
      weeks: [1],
      kind: 'regular' as const,
    };
    const saved: Timetable = {
      ...timetable,
      meetings: [meeting],
      periods: [{ period: 1, label: null, start: '08:00', end: '09:40' }],
    };

    async function openDetailDuringRefresh() {
      preparePersistedSession();
      vi.mocked(loadCurrentPointer).mockReturnValue({
        termKey: '2026-3',
        weekOneMonday: '2026-09-07',
      });
      vi.mocked(loadTimetableCache).mockReturnValue(saved);
      listTerms.mockResolvedValueOnce([term]);
      const pending = deferred<Timetable>();
      fetchTerm.mockImplementationOnce(() => pending.promise);
      const { ctx } = abortableCtx(new AbortController());
      const loading = scheduleView.load(ctx);
      await vi.waitFor(() => {
        expect(fetchTerm).toHaveBeenCalled();
      });
      scheduleView.enter({ kind: 'course', name: 'Graph Theory' }, ctx);
      return { ctx, loading, pending };
    }

    const screen = (ctx: AppContext) => stripAnsi(scheduleView.render(ctx).join('\n'));

    it('opens the slot picked on Home rather than the first of that course', async () => {
      const { ctx, loading, pending } = await openDetailDuringRefresh();
      const second = { ...meeting, weekday: 4 as const, location: 'C303' };
      pending.resolve({ ...saved, meetings: [meeting, second] });
      await loading;
      expect(scheduleView.enter({ kind: 'class', meeting: second }, ctx)).toBe(true);
      expect(screen(ctx)).toContain('C303');
    });

    it('keeps the open detail and brings its data up to date', async () => {
      const { ctx, loading, pending } = await openDetailDuringRefresh();
      expect(screen(ctx)).toContain('A101');
      expect(scheduleView.status()).toEqual({ kind: 'loading' });

      pending.resolve({ ...saved, meetings: [{ ...meeting, location: 'B202' }] });
      await loading;

      expect(scheduleView.page()).toBe('meetingDetail|Graph Theory');
      expect(screen(ctx)).toContain('B202');
      expect(scheduleView.status()).toBeUndefined();
      expect(saveTimetableCacheMock).toHaveBeenCalledOnce();
    });

    it('keeps the saved timetable and says it is offline when the refresh fails', async () => {
      const { ctx, loading, pending } = await openDetailDuringRefresh();
      pending.reject(new Error('Network down'));
      await loading;

      expect(scheduleView.page()).toBe('meetingDetail|Graph Theory');
      expect(screen(ctx)).toContain('A101');
      expect(scheduleView.status()).toEqual({ kind: 'offline', since: saved.fetchedAt });
    });
  });

  it('closes a login that resolves after abort without saving its session', async () => {
    vi.mocked(loadCurrentPointer).mockReturnValue(null);
    vi.mocked(loadTimetableCache).mockReturnValue(null);
    sessionStoreLoad.mockReturnValue(null);
    const pendingLogin = deferred<{
      timetableTransport: Record<string, never>;
      snapshot: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    }>();
    loginWithStudentPasswordMock.mockImplementationOnce(() => pendingLogin.promise);
    const controller = new AbortController();
    const { ctx, rerender } = abortableCtx(controller);
    await scheduleView.load(ctx);
    scheduleView.handleKey('\r', ctx);
    scheduleView.handleKey('20260001', ctx);
    scheduleView.handleKey('\r', ctx);
    scheduleView.handleKey('password', ctx);
    scheduleView.handleKey('\r', ctx);
    expect(loginWithStudentPasswordMock).toHaveBeenCalledWith('20260001', 'password', {
      signal: controller.signal,
    });
    const rendersBeforeAbort = rerender.mock.calls.length;

    controller.abort();
    await scheduleView.dispose();
    pendingLogin.resolve({
      timetableTransport: {},
      snapshot: vi.fn(),
      close: sessionClose,
    });
    await vi.waitFor(() => {
      expect(sessionClose).toHaveBeenCalledOnce();
    });

    expect(sessionStoreSave).not.toHaveBeenCalled();
    expect(rerender).toHaveBeenCalledTimes(rendersBeforeAbort);
  });
});

describe('scheduleView student records', () => {
  const term: AcademicTerm = {
    academicYear: '2026',
    semester: '3',
    academicYearLabel: '2026-2027',
    semesterLabel: '1',
    current: true,
  };
  const recordsTransport = vi.fn();

  beforeEach(async () => {
    await scheduleView.dispose();
    vi.mocked(loadCurrentPointer).mockReturnValue(null);
    vi.mocked(loadTimetableCache).mockReturnValue(null);
    sessionStoreLoad.mockReturnValue(null);
    loadWeekOneMock.mockReturnValue(null);
    listTerms.mockResolvedValue([term]);
    recordsTransport.mockReset().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            items: [
              {
                xnm: '2026',
                xqm: '3',
                kcmc: 'Synthetic Algorithms',
                kssj: '未放开不可查',
                cj: '良好',
              },
            ],
            currentPage: 1,
            totalPage: 1,
            totalResult: 1,
          }),
        ),
      ),
    );
    loginWithStudentPasswordMock.mockImplementation(() =>
      Promise.resolve({
        timetableTransport: recordsTransport,
        snapshot: vi.fn().mockResolvedValue({}),
        close: sessionClose,
      }),
    );
  });

  afterEach(async () => {
    await scheduleView.dispose();
  });

  function login(ctx: AppContext) {
    scheduleView.handleKey('SYNTHETIC-ID', ctx);
    scheduleView.handleKey('\r', ctx);
    scheduleView.handleKey('synthetic-password', ctx);
    scheduleView.handleKey('\r', ctx);
  }

  it.each(['exams', 'grades'] as const)(
    'opens %s after login without fetching a timetable or asking for a first-week date',
    async (kind) => {
      const ctx = fakeCtx();
      await scheduleView.load(ctx);
      scheduleView.handleKey('\x1b[B', ctx);
      if (kind === 'grades') scheduleView.handleKey('\x1b[B', ctx);
      scheduleView.handleKey('\r', ctx);
      expect(scheduleView.capturesInput()).toBe(true);
      login(ctx);
      await vi.waitFor(() => {
        expect(recordsTransport).toHaveBeenCalledOnce();
        expect(scheduleView.isBusy()).toBe(false);
      });
      expect(fetchTerm).not.toHaveBeenCalled();
      expect(saveWeekOneMock).not.toHaveBeenCalled();
      const rendered = stripAnsi(scheduleView.render(ctx).join('\n'));
      expect(rendered).toContain('Synthetic Algorithms');
      expect(rendered).toContain(t().records[kind]);
      expect(rendered).not.toContain(t().timetable.weekOneAutoFailed);
      expect(scheduleView.scrollsBody()).toBe(false);
      expect(scheduleView.handleBack(ctx)).toBe(true);
      expect(scheduleView.render(ctx).join('\n')).not.toContain('Synthetic Algorithms');
    },
  );

  it('returns from the first-week prompt to records without asking for another login', async () => {
    sessionStoreLoad.mockReturnValue({ jar: { cookies: [] } });
    restoreNbtSessionMock.mockResolvedValue({
      timetableTransport: recordsTransport,
      snapshot: vi.fn(),
      close: sessionClose,
    });
    const ctx = fakeCtx();
    await scheduleView.load(ctx);
    expect(stripAnsi(scheduleView.render(ctx).join('')).replace(/\s/g, '')).toContain(
      t().timetable.weekOneAutoFailed.replace(/\s/g, ''),
    );
    expect(scheduleView.handleBack(ctx)).toBe(true);
    expect(scheduleView.capturesInput()).toBe(false);
    expect(scheduleView.render(ctx).join('\n')).toContain(t().timetable.publicLoginAction);
    scheduleView.handleKey('\x1b[B', ctx);
    scheduleView.handleKey('\r', ctx);
    await vi.waitFor(() => {
      expect(recordsTransport).toHaveBeenCalledOnce();
      expect(scheduleView.isBusy()).toBe(false);
    });
    expect(loginWithStudentPasswordMock).not.toHaveBeenCalled();
    expect(fetchTerm).not.toHaveBeenCalled();
  });

  it('keeps records open when a cached timetable refresh finishes later', async () => {
    vi.mocked(loadCurrentPointer).mockReturnValue({
      termKey: '2026-3',
      weekOneMonday: '2026-09-07',
    });
    vi.mocked(loadTimetableCache).mockReturnValue({
      term,
      meetings: [],
      periods: [],
      calendarDays: [],
      warnings: [],
      unresolvedItems: [],
      fetchedAt: new Date(),
    });
    sessionStoreLoad.mockReturnValue({ jar: { cookies: [] } });
    restoreNbtSessionMock.mockResolvedValue({
      timetableTransport: recordsTransport,
      snapshot: vi.fn(),
      close: sessionClose,
    });
    let finishRefresh: (terms: AcademicTerm[]) => void = () => undefined;
    listTerms.mockImplementationOnce(
      () =>
        new Promise<AcademicTerm[]>((resolve) => {
          finishRefresh = resolve;
        }),
    );
    const ctx = fakeCtx();
    const loading = scheduleView.load(ctx);
    await vi.waitFor(() => {
      expect(listTerms).toHaveBeenCalledOnce();
    });
    scheduleView.handleKey('c', ctx);
    await vi.waitFor(() => {
      expect(recordsTransport).toHaveBeenCalledOnce();
      expect(scheduleView.isBusy()).toBe(false);
    });
    finishRefresh([term]);
    await loading;
    expect(scheduleView.render(ctx).join('\n')).toContain('Synthetic Algorithms');
    expect(fetchTerm).not.toHaveBeenCalled();
    expect(saveTimetableCacheMock).not.toHaveBeenCalled();
  });

  it('returns to login after expiry and resumes the selected query', async () => {
    recordsTransport.mockResolvedValueOnce(new Response(null, { status: 401 }));
    const ctx = fakeCtx();
    await scheduleView.load(ctx);
    scheduleView.handleKey('\x1b[B', ctx);
    scheduleView.handleKey('\r', ctx);
    login(ctx);
    await vi.waitFor(() => {
      expect(sessionStoreClear).toHaveBeenCalled();
      expect(scheduleView.capturesInput()).toBe(true);
    });
    expect(scheduleView.render(ctx).join('\n')).not.toContain('Synthetic Algorithms');
    login(ctx);
    await vi.waitFor(() => {
      expect(recordsTransport).toHaveBeenCalledTimes(2);
      expect(scheduleView.isBusy()).toBe(false);
    });
    expect(scheduleView.render(ctx).join('\n')).toContain('Synthetic Algorithms');
    expect(fetchTerm).not.toHaveBeenCalled();
    scheduleView.handleKey('x', ctx);
    expect(scheduleView.render(ctx).join('\n')).not.toContain('Synthetic Algorithms');
    expect(sessionStoreClear).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => {
      expect(sessionClose).toHaveBeenCalledTimes(2);
    });
  });
});
