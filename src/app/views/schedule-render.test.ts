import { describe, it, expect, beforeAll } from 'vitest';
import chalk from 'chalk';
import {
  examFor,
  renderSchedule,
  hubShortcuts,
  moreShortcuts,
  type ScheduleViewState,
} from './schedule-render.js';
import { ListField } from '../fields/list-field.js';
import { TextField } from '../fields/text-field.js';
import { setLanguage, t } from '../../i18n/index.js';
import { resetIconCache } from '../../core/icons.js';
import { campusDateTime } from '@nbtca/nbtcal/timetable';
import { stripAnsi, visualWidth } from '../../core/text.js';
import type { CourseDetails, Timetable, TimetableMeeting } from '@nbtca/nbtcal/timetable';
import type { StudentExam } from '@nbtca/nbtcal/academic';
import type { Event } from '../../features/calendar.js';

beforeAll(() => {
  setLanguage('en');
  process.env['NBTCA_ICON_MODE'] = 'unicode';
  resetIconCache();
});

function defined<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Expected fixture value');
  return value;
}

const timetable: Timetable = {
  term: { academicYear: '2026', semester: '3' },
  meetings: [
    {
      sourceId: null,
      courseName: 'Math',
      teacherNames: ['Dr Li'],
      location: 'Room 201',
      weekday: 1,
      startPeriod: 1,
      endPeriod: 2,
      weeks: [1],
      kind: 'regular',
    },
  ],
  unresolvedItems: [{ kind: 'practice', itemIndex: 0, sourceFields: { kcmc: 'Fitness test' } }],
  periods: [
    { period: 1, label: null, start: '08:00', end: '08:45' },
    { period: 2, label: null, start: '08:55', end: '09:40' },
  ],
  calendarDays: [],
  warnings: [],
  fetchedAt: new Date('2026-09-07T00:00:00Z'),
};

const busyTimetable: Timetable = {
  ...timetable,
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
    {
      sourceId: null,
      courseName: 'Physics',
      teacherNames: ['Dr Wu'],
      location: 'Room 105',
      weekday: 1,
      startPeriod: 3,
      endPeriod: 3,
      weeks: [1],
      kind: 'regular',
    },
  ],
  periods: Array.from({ length: 12 }, (_, i) => ({
    period: i + 1,
    label: null,
    start: `${String(8 + i).padStart(2, '0')}:00`,
    end: `${String(8 + i).padStart(2, '0')}:45`,
  })),
};

describe('renderSchedule', () => {
  it('loading mode shows a loading hint', () => {
    const out = stripAnsi(renderSchedule({ mode: 'loading' }, new Date()).join('\n'));
    expect(out.length).toBeGreaterThan(0);
  });

  it.each([
    'The academic timetable service returned an unexpected authentication error',
    '教务系统暂时无法完成课表身份验证请稍后重试',
  ])('wraps complete error feedback at twenty columns', (message) => {
    const lines = renderSchedule({ mode: 'error', errorMessage: message }, new Date(), 100, 20);
    const text = lines.map((line) => stripAnsi(line).trim()).join(message.includes(' ') ? ' ' : '');

    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toBe(message);
  });

  it('wraps authenticating status feedback at twenty columns', () => {
    const message = 'Refreshing timetable data from the academic system';
    const lines = renderSchedule(
      { mode: 'authenticating', statusMessage: message },
      new Date(),
      100,
      20,
    );
    const text = lines.map(stripAnsi).join(' ').replace(/\s+/g, ' ').trim();

    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toBe(message);
  });

  it('wraps login errors without displacing the input field', () => {
    const message = 'The saved session expired and requires authentication again';
    const idField = new TextField({ message: 'ID' });
    const lines = renderSchedule(
      {
        mode: 'needsLoginId',
        errorMessage: message,
        idField,
      },
      new Date(),
      100,
      20,
    );
    const text = lines.map(stripAnsi).join(' ').replace(/\s+/g, ' ').trim();

    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toContain(message);
    expect(text).toContain('ID');
  });

  it('needsLoginId mode renders the id field', () => {
    const idField = new TextField({ message: 'Student id' });
    const out = stripAnsi(renderSchedule({ mode: 'needsLoginId', idField }, new Date()).join('\n'));
    expect(out).toContain('Student id');
  });

  it.each([
    ['First-week Monday (YYYY-MM-DD)', 'For example 2026-09-07'],
    ['请输入第一周周一日期', '例如 2026-09-07'],
  ])('fits a complete week-one input within twenty columns', (message, placeholder) => {
    const weekOneField = new TextField({ message, placeholder });
    const lines = renderSchedule({ mode: 'needsWeekOne', weekOneField }, new Date(), 5, 20);
    const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

    expect(lines.length).toBeLessThanOrEqual(5);
    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toContain(message.replace(/\s/g, ''));
    expect(text).toContain(placeholder.replace(/\s/g, ''));
    expect(lines.filter((line) => /[→>]/u.test(stripAnsi(line)))).toHaveLength(1);
  });

  it('hub mode shows the next-class banner, today, and the unresolved badge', () => {
    const out = stripAnsi(
      renderSchedule(
        {
          mode: 'hub',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable,
        },
        campusDateTime('2026-09-07', '07:00'),
      ).join('\n'),
    );
    expect(out).toContain('Math');
    expect(out).toContain('[u] ⚠ Needs attention 1');
  });

  it('keeps the hub usable when an incomplete period table cannot produce occurrences', () => {
    const incomplete = { ...timetable, periods: timetable.periods.slice(0, 1) };
    const out = stripAnsi(
      renderSchedule(
        { mode: 'hub', key: '2026-3', weekOne: '2026-09-07', timetable: incomplete },
        campusDateTime('2026-09-07', '07:00'),
      ).join('\n'),
    );

    expect(out).toContain('No upcoming class');
    expect(out).toContain('Math');
  });

  it('fits the next-class banner to the terminal width', () => {
    const lines = renderSchedule(
      {
        mode: 'hub',
        key: '2026-3',
        weekOne: '2026-09-07',
        timetable,
      },
      campusDateTime('2026-09-07', '07:00'),
      19,
      40,
    );
    const banner = lines.find((line) => stripAnsi(line).includes('Next'));

    expect(banner).toBeDefined();
    expect(visualWidth(banner ?? '')).toBeLessThanOrEqual(40);
    expect(stripAnsi(banner ?? '')).toContain('1h 0m');
    expect(stripAnsi(banner ?? '')).not.toContain('Room 201');
  });

  it('hub mode shows the shortcut bar instead of a vertical menu', () => {
    const out = stripAnsi(
      renderSchedule(
        {
          mode: 'hub',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable,
        },
        campusDateTime('2026-09-07', '07:00'),
      ).join('\n'),
    );
    expect(out).toContain('[w] Browse weeks');
    expect(out).toContain('[m] More');
    expect(out).not.toContain('Log out');
  });

  it('wraps hub status feedback and keeps it in the height budget', () => {
    const message = 'The timetable export completed with a recoverable warning';
    const lines = renderSchedule(
      {
        mode: 'hub',
        key: '2026-3',
        weekOne: '2026-09-07',
        timetable,
        statusMessage: message,
      },
      campusDateTime('2026-09-07', '20:00'),
      19,
      20,
    );
    const text = lines.map(stripAnsi).join(' ').replace(/\s+/g, ' ').trim();

    expect(lines.length).toBeLessThanOrEqual(19);
    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toContain('No upcoming classes');
    expect(text).toContain(message);
  });

  it('hub mode shows a "term not started" state instead of a negative week when weekOne is in the future', () => {
    const out = stripAnsi(
      renderSchedule(
        {
          mode: 'hub',
          key: '2026-3',
          weekOne: '2099-01-05',
          timetable,
        },
        campusDateTime('2026-09-07', '07:00'),
      ).join('\n'),
    );
    expect(out).toContain("Term hasn't started yet");
    expect(out).toContain('2099-01-05');
    expect(out).not.toMatch(/Week -\d/);
  });

  describe('term-not-started week-1 preview', () => {
    it('shows a week-1 preview grid on a tall, wide terminal even though the term has not started', () => {
      const out = stripAnsi(
        renderSchedule(
          {
            mode: 'hub',
            key: '2026-3',
            weekOne: '2099-01-05',
            timetable: busyTimetable,
          },
          campusDateTime('2026-09-07', '07:00'),
          45,
          150,
        ).join('\n'),
      );
      expect(out).toContain("Term hasn't started yet");
      expect(out).toContain('Week 1 preview');
      expect(out).toContain('Room 105');
      expect(out).toContain('19:00'); // busyTimetable's 12-period table starts period 12 at 19:00
    });

    it('falls back to the single-day view on a short terminal even though the term has not started', () => {
      const out = stripAnsi(
        renderSchedule(
          {
            mode: 'hub',
            key: '2026-3',
            weekOne: '2099-01-05',
            timetable: busyTimetable,
          },
          campusDateTime('2026-09-07', '07:00'),
          19,
          150,
        ).join('\n'),
      );
      expect(out).toContain('Week 1 preview');
      expect(out).not.toContain('19:00'); // the full grid's own period-12 row, not shown in the day view
      expect(out).toContain('Room 201'); // the single-day view's own location column
    });

    it('falls back to the single-day view on a narrow terminal even though the term has not started', () => {
      const out = stripAnsi(
        renderSchedule(
          {
            mode: 'hub',
            key: '2026-3',
            weekOne: '2099-01-05',
            timetable: busyTimetable,
          },
          campusDateTime('2026-09-07', '07:00'),
          45,
          80,
        ).join('\n'),
      );
      expect(out).toContain('Week 1 preview');
      expect(out).not.toContain('19:00');
      expect(out).toContain('Room 201');
    });

    it('shows an empty week-1 preview without crashing when there are no meetings at all', () => {
      const emptyTimetable: Timetable = { ...timetable, meetings: [] };
      expect(() =>
        renderSchedule(
          {
            mode: 'hub',
            key: '2026-3',
            weekOne: '2099-01-05',
            timetable: emptyTimetable,
          },
          campusDateTime('2026-09-07', '07:00'),
          45,
          150,
        ),
      ).not.toThrow();
      const out = stripAnsi(
        renderSchedule(
          {
            mode: 'hub',
            key: '2026-3',
            weekOne: '2099-01-05',
            timetable: emptyTimetable,
          },
          campusDateTime('2026-09-07', '07:00'),
          45,
          150,
        ).join('\n'),
      );
      expect(out).toContain('Week 1 preview');
      expect(out).not.toContain('Math');
    });

    it('never collapses the week-1 preview into one array entry', () => {
      const lines = renderSchedule(
        {
          mode: 'hub',
          key: '2026-3',
          weekOne: '2099-01-05',
          timetable: busyTimetable,
        },
        campusDateTime('2026-09-07', '07:00'),
        45,
        150,
      );
      for (const line of lines) {
        expect(line).not.toContain('\n');
      }
    });
  });

  it('hub mode never collapses a multi-line renderer output into one array entry', () => {
    const lines = renderSchedule(
      {
        mode: 'hub',
        key: '2026-3',
        weekOne: '2026-09-07',
        timetable,
      },
      campusDateTime('2026-09-07', '07:00'),
    );
    for (const line of lines) {
      expect(line).not.toContain('\n');
    }
  });

  describe('adaptive week section', () => {
    it('shows the full week grid inline on a tall, wide terminal, with the shortcut bar still reachable', () => {
      const out = stripAnsi(
        renderSchedule(
          {
            mode: 'hub',
            key: '2026-3',
            weekOne: '2026-09-07',
            timetable: busyTimetable,
          },
          campusDateTime('2026-09-07', '07:00'),
          45,
          150,
        ).join('\n'),
      );
      expect(out).toContain('Physics'); // only the full grid places period-3 courses distinctly
      expect(out).toContain('19:00'); // busyTimetable's 12-period table starts period 12 at 19:00
      expect(out).toContain('[m] More'); // shortcut bar still rendered underneath
    });

    it('falls back to the single-day view on a short terminal', () => {
      const out = stripAnsi(
        renderSchedule(
          {
            mode: 'hub',
            key: '2026-3',
            weekOne: '2026-09-07',
            timetable: busyTimetable,
          },
          campusDateTime('2026-09-07', '07:00'),
          19,
          150,
        ).join('\n'),
      );
      expect(out).not.toContain('19:00'); // the full grid's own period-12 row
      expect(out).toContain('Room 201'); // the single-day view's own location column
    });

    it('falls back to the single-day view on a narrow terminal, even with plenty of height', () => {
      const out = stripAnsi(
        renderSchedule(
          {
            mode: 'hub',
            key: '2026-3',
            weekOne: '2026-09-07',
            timetable: busyTimetable,
          },
          campusDateTime('2026-09-07', '07:00'),
          45,
          80,
        ).join('\n'),
      );
      expect(out).not.toContain('19:00');
      expect(out).toContain('Room 201');
    });

    it('does not render today twice when the hub falls back to the single-day view', () => {
      const lines = renderSchedule(
        {
          mode: 'hub',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable: busyTimetable,
        },
        campusDateTime('2026-09-07', '07:00'),
        12,
        80,
      ).map(stripAnsi);

      expect(lines.filter((line) => line.includes('08:00'))).toHaveLength(1);
    });

    it('keeps the gap before the week heading after the banner gap is dropped', () => {
      const render = (rows: number) =>
        renderSchedule(
          { mode: 'hub', key: '2026-3', weekOne: '2026-09-07', timetable: busyTimetable },
          campusDateTime('2026-09-07', '07:00'),
          rows,
          100,
        ).map(stripAnsi);
      const roomy = render(40);
      const tight = render(roomy.length - 1);
      const weekIndex = tight.findIndex((line) => line.trim() === 'This week');
      expect(tight[1]?.trim()).not.toBe('');
      expect(tight[weekIndex - 1]?.trim()).toBe('');
    });

    it('shows the week agenda instead of one day when it fits below a hundred columns', () => {
      const lines = renderSchedule(
        { mode: 'hub', key: '2026-3', weekOne: '2026-09-07', timetable: busyTimetable },
        campusDateTime('2026-09-07', '07:00'),
        25,
        100,
      ).map(stripAnsi);
      const out = lines.join('\n');

      expect(out).toMatch(/Mon 9\/7\S? +08:00\S* +Math/);
      expect(out).toMatch(/ +10:00\S* +Physics/);
      expect(out).toContain('Sun');
      expect(lines.some((line) => line.trimStart().startsWith('←'))).toBe(false);
    });

    it('shows the class under the cursor beside the week from 100 columns up', () => {
      const render = (cols: number, weekday: 1 | 7): string[] =>
        renderSchedule(
          {
            mode: 'hub',
            key: '2026-3',
            weekOne: '2026-09-07',
            timetable: busyTimetable,
            gridCursor: { weekday, period: 1 },
          },
          campusDateTime('2026-09-07', '07:00'),
          25,
          cols,
        ).map(stripAnsi);

      const wide = render(100, 1);
      expect(wide.some((line) => /│ +Time +Mon 08:00/.test(line))).toBe(true);
      expect(wide.every((line) => visualWidth(line) <= 100)).toBe(true);
      expect(render(100, 7)).toHaveLength(wide.length);
      expect(render(99, 1).join('\n')).not.toContain('│');
    });

    it('offers the other weeks beside the grid of this week too', () => {
      const render = (rows: number, cols: number): string =>
        stripAnsi(
          renderSchedule(
            { mode: 'hub', key: '2026-3', weekOne: '2026-09-07', timetable: busyTimetable },
            campusDateTime('2026-09-07', '07:00'),
            rows,
            cols,
          ).join('\n'),
        );

      expect(render(45, 120)).toMatch(/19:00.19:45/);
      expect(render(45, 120)).toContain('[w]');
      expect(render(25, 100)).toContain('[w]');
    });

    it.each([
      ['en', 'Saved: '],
      ['zh', '已保存：'],
    ] as const)(
      'keeps the grid after an export and shows the path on one line (%s)',
      (lang, prefix) => {
        setLanguage(lang);
        try {
          const exportedPath = `/Users/someone/${'nested-directory/'.repeat(8)}timetable-2026-3.ics`;
          const lines = renderSchedule(
            {
              mode: 'hub',
              key: '2026-3',
              weekOne: '2026-09-07',
              timetable: busyTimetable,
              exportedPath,
            },
            campusDateTime('2026-09-07', '07:00'),
            35,
            120,
          ).map(stripAnsi);
          const status = lines.filter((line) => line.includes(prefix));

          expect(lines.join('\n')).toContain('19:00');
          expect(status).toHaveLength(1);
          expect(status[0]).toMatch(/^ {3}\S.*\/Users\/someone\/.*….*\/timetable-2026-3\.ics$/);
          expect(lines.every((line) => visualWidth(line) <= 120 - 3)).toBe(true);
          expect(lines.length).toBeLessThanOrEqual(35);
        } finally {
          setLanguage('en');
        }
      },
    );

    it('wraps the full shortcut bar within a narrow terminal', () => {
      const lines = renderSchedule(
        {
          mode: 'hub',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable,
        },
        campusDateTime('2026-09-07', '07:00'),
        19,
        40,
      );
      const shortcutLines = lines.filter((line) => /\[(?:w|a|c|u|m)\]/.test(stripAnsi(line)));
      const text = stripAnsi(shortcutLines.join('\n'));

      expect(shortcutLines.length).toBeGreaterThan(1);
      expect(shortcutLines.every((line) => visualWidth(line) <= 40)).toBe(true);
      expect(text).toContain('Browse weeks');
      expect(text).toContain('Grades');
      expect(text).toContain('Needs attention');
      expect(text).toContain('More');
    });

    it('keeps shortcut keys inside the frame in a 40x12 terminal', () => {
      const lines = renderSchedule(
        { mode: 'hub', key: '2026-3', weekOne: '2026-09-07', timetable },
        campusDateTime('2026-09-07', '07:00'),
        7,
        40,
      );
      const text = stripAnsi(lines.join('\n'));

      const shortcutLines = lines.filter((line) => /\[(?:w|a|c|u|m)\]/.test(stripAnsi(line)));
      expect(lines.length).toBeLessThanOrEqual(7);
      expect(shortcutLines.every((line) => visualWidth(line) <= 37)).toBe(true);
      for (const key of ['w', 'a', 'c', 'u', 'm']) {
        expect(text).toContain(`[${key}]`);
      }
    });

    it('keeps every shortcut key visible in a five-row body', () => {
      const lines = renderSchedule(
        {
          mode: 'hub',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable,
        },
        campusDateTime('2026-09-07', '07:00'),
        5,
        40,
      );
      const visible = stripAnsi(lines.slice(0, 5).join('\n'));

      expect(lines.length).toBeLessThanOrEqual(5);
      for (const key of ['w', 'a', 'c', 'u', 'm']) expect(visible).toContain(`[${key}]`);
    });

    it('keeps a late-week cursor visible in the narrow hub switcher', () => {
      const lines = renderSchedule(
        {
          mode: 'hub',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable,
          gridCursor: { weekday: 6, period: 1 },
        },
        campusDateTime('2026-09-07', '07:00'),
        12,
        40,
      );
      const switcher = lines.find((line) => stripAnsi(line).includes('[Sat]'));

      expect(switcher).toBeDefined();
      expect(visualWidth(switcher ?? '')).toBeLessThanOrEqual(40);
    });

    it('fits a long course in the narrow single-day timeline', () => {
      const longCourseTimetable: Timetable = {
        ...timetable,
        meetings: [{ ...defined(timetable.meetings[0]), courseName: 'Distributed Systems' }],
      };
      const lines = renderSchedule(
        {
          mode: 'hub',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable: longCourseTimetable,
        },
        campusDateTime('2026-09-07', '07:00'),
        19,
        40,
      );
      const timelineLine = lines.find((line) => stripAnsi(line).includes('08:00'));
      const text = stripAnsi(timelineLine ?? '');

      expect(timelineLine).toBeDefined();
      expect(visualWidth(timelineLine ?? '')).toBeLessThanOrEqual(40);
      expect(text).toContain('Distributed Systems');
      expect(text).not.toContain('Room 201');
    });

    it('never collapses the inline grid into one array entry', () => {
      const lines = renderSchedule(
        {
          mode: 'hub',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable: busyTimetable,
        },
        campusDateTime('2026-09-07', '07:00'),
        45,
        150,
      );
      for (const line of lines) {
        expect(line).not.toContain('\n');
      }
    });

    it('prefers the agenda over a grid that would clip names, until the frame cannot grow', () => {
      const longName = '习近平新时代中国特色社会主义';
      const longNameTimetable: Timetable = {
        ...timetable,
        meetings: [
          {
            sourceId: null,
            courseName: longName,
            teacherNames: ['Dr Wu'],
            location: 'Room 105',
            weekday: 1,
            startPeriod: 1,
            endPeriod: 1,
            weeks: [1],
            kind: 'regular',
          },
        ],
      };
      const narrowLines = renderSchedule(
        {
          mode: 'hub',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable: longNameTimetable,
        },
        campusDateTime('2026-09-07', '07:00'),
        45,
        100,
      ).map((l) => stripAnsi(l));
      const wideLines = renderSchedule(
        {
          mode: 'hub',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable: longNameTimetable,
        },
        campusDateTime('2026-09-07', '07:00'),
        45,
        120,
      ).map((l) => stripAnsi(l));
      const gridRow = (lines: string[]): string | undefined =>
        lines.find((l) => /^\s*08:00.08:45 /.test(l));

      expect(gridRow(narrowLines)).toBeUndefined();
      expect(narrowLines.join('\n')).toMatch(new RegExp(`08:00\\S* +${longName}`));
      expect(gridRow(wideLines)).toContain(longName);
    });
  });

  it('week mode renders the grid', () => {
    const out = stripAnsi(
      renderSchedule(
        {
          mode: 'week',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable,
        },
        campusDateTime('2026-09-07', '09:00'),
      ).join('\n'),
    );
    expect(out).toContain('Math');
  });

  it('week mode threads the cursor into renderWeekGrid', () => {
    const level = chalk.level;
    chalk.level = 3;
    try {
      const withCursor = renderSchedule(
        {
          mode: 'week',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable,
          gridCursor: { weekday: 1, period: 1 },
        },
        campusDateTime('2026-09-07', '09:00'),
      ).join('\n');
      const without = renderSchedule(
        {
          mode: 'week',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable,
        },
        campusDateTime('2026-09-07', '09:00'),
      ).join('\n');
      expect(withCursor).not.toBe(without);
    } finally {
      chalk.level = level;
    }
  });

  it('meetingDetail mode renders the full meeting detail card', () => {
    const out = stripAnsi(
      renderSchedule(
        {
          mode: 'meetingDetail',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable,
          detailMeeting: defined(timetable.meetings[0]),
        },
        campusDateTime('2026-09-07', '09:00'),
      ).join('\n'),
    );
    expect(out).toContain('Math');
    expect(out).toContain('Room 201');
  });

  it('threads terminal width into the meeting detail card', () => {
    const detailMeeting = {
      ...defined(timetable.meetings[0]),
      courseName: 'Advanced Distributed Systems Architecture',
      location: 'International Innovation Center Room 304',
      teacherNames: ['Alexandria Montgomery', 'Bartholomew Richardson'],
    };
    const lines = renderSchedule(
      {
        mode: 'meetingDetail',
        key: '2026-3',
        weekOne: '2026-09-07',
        timetable: { ...timetable, meetings: [detailMeeting] },
        detailMeeting,
      },
      campusDateTime('2026-09-07', '09:00'),
      100,
      20,
    );
    const text = lines.map(stripAnsi).join(' ').replace(/\s+/g, ' ').trim();

    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toContain('Advanced Distributed Systems Architecture');
    expect(text).toContain('International Innovation Center Room 304');
    expect(text).toContain('Alexandria Montgomery, Bartholomew Richardson');
  });

  it('meetingDetail mode shows an error message when there is no detail meeting to show', () => {
    const out = stripAnsi(renderSchedule({ mode: 'meetingDetail' }, new Date()).join('\n'));
    expect(out.trim().length).toBeGreaterThan(0);
  });

  it('unresolved mode lists the unresolved item', () => {
    const out = stripAnsi(
      renderSchedule(
        {
          mode: 'unresolved',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable,
        },
        new Date(),
      ).join('\n'),
    );
    expect(out).toContain('Fitness test');
  });

  it('threads terminal width into unresolved items', () => {
    const unresolvedItems = [
      {
        kind: 'practice' as const,
        itemIndex: 0,
        sourceFields: {
          kcmc: 'Advanced Physical Education Practice',
          sjkcgs: 'Campus fitness assessment during teaching week sixteen',
        },
      },
    ];
    const lines = renderSchedule(
      {
        mode: 'unresolved',
        key: '2026-3',
        weekOne: '2026-09-07',
        timetable: { ...timetable, unresolvedItems },
      },
      new Date(),
      100,
      20,
    );
    const text = lines.map(stripAnsi).join(' ').replace(/\s+/g, ' ').trim();

    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toContain('Advanced Physical Education Practice');
    expect(text).toContain('Campus fitness assessment during teaching week sixteen');
  });

  it('termDensity mode renders the term density strip with its own title', () => {
    const out = stripAnsi(
      renderSchedule(
        {
          mode: 'termDensity',
          key: '2026-3',
          weekOne: '2026-09-07',
          timetable,
        },
        campusDateTime('2026-09-07', '09:00'),
      ).join('\n'),
    );
    expect(out).toContain('Term density');
  });

  it.each([
    ['Switch term', '2026-2027 Academic Year Term One', 'Current'],
    ['切换学期', '2026-2027学年第一学期', '当前'],
  ])(
    'fits a complete term-picker option within five rows and twenty columns',
    (title, label, current) => {
      const termField = new ListField({
        title,
        options: [{ value: '2026:1', label, hint: current }],
      });
      const lines = renderSchedule({ mode: 'termPicker', termField }, new Date(), 5, 20);
      const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

      expect(lines.length).toBeLessThanOrEqual(5);
      expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
      expect(text).toContain(label.replace(/\s/g, ''));
      expect(text).toContain(current);
      expect(lines.filter((line) => /[→>]/u.test(stripAnsi(line)))).toHaveLength(1);
    },
  );

  it('threads terminal width into the term density view', () => {
    const weeks = Array.from({ length: 18 }, (_, index) => index + 1);
    const densityTimetable: Timetable = {
      ...timetable,
      meetings: [{ ...defined(timetable.meetings[0]), weeks }],
    };
    const lines = renderSchedule(
      {
        mode: 'termDensity',
        key: '2026-3',
        weekOne: '2026-09-07',
        timetable: densityTimetable,
      },
      campusDateTime('2027-01-04', '09:00'),
      100,
      20,
    );
    const plain = lines.map(stripAnsi);
    const weekNumbers = plain
      .filter((line) => /^\s+\d+(?:\s+\d+)*$/.test(line))
      .flatMap((line) => line.trim().split(/\s+/).map(Number));

    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(weekNumbers).toEqual(weeks);
    expect(plain.some((line) => line.includes('This week'))).toBe(true);
  });

  it('error mode shows the error message', () => {
    const out = stripAnsi(
      renderSchedule({ mode: 'error', errorMessage: 'Something broke' }, new Date()).join('\n'),
    );
    expect(out).toContain('Something broke');
  });
});

describe('hubShortcuts', () => {
  const baseTimetable: Omit<Timetable, 'unresolvedItems'> = {
    term: { academicYear: '2026', semester: '3' },
    meetings: [],
    periods: [],
    calendarDays: [],
    warnings: [],
    fetchedAt: new Date('2026-09-07T00:00:00Z'),
  };

  it('does not include an unresolved-items shortcut when there are none', () => {
    const shortcuts = hubShortcuts({ ...baseTimetable, unresolvedItems: [] });
    expect(shortcuts.find((s) => s.key === 'u')).toBeUndefined();
  });

  it('includes an unresolved-items shortcut with a count when there are unresolved items', () => {
    const shortcuts = hubShortcuts({
      ...baseTimetable,
      unresolvedItems: [{ kind: 'practice', itemIndex: 0, sourceFields: { kcmc: 'Fitness test' } }],
    });
    const unresolved = shortcuts.find((s) => s.key === 'u');
    expect(unresolved).toBeDefined();
    expect(unresolved?.label).toContain('1');
  });

  it('names the everyday actions and leaves the others to the More page', () => {
    const shortcuts = hubShortcuts({ ...baseTimetable, unresolvedItems: [] });
    expect(shortcuts.map((s) => s.key)).toEqual(['w', 'a', 'c', 'm']);
    expect(moreShortcuts().map((s) => s.key)).toEqual(['r', 'y', 't', 'e', 's', 'x']);
  });
});

describe('renderSchedule — public mode', () => {
  it('marks a cached school calendar when its refresh fails', () => {
    const out = stripAnsi(
      renderSchedule(
        {
          mode: 'public',
          publicStale: true,
          publicWindow: { status: 'onBreak', breakTitle: '暑假' },
        },
        new Date(),
      ).join('\n'),
    );
    expect(out).toContain(t().common.offline);
    expect(out).toContain('暑假');
  });

  it.each([
    ['en', 'Academic calendar not available yet', 'Log in to export your timetable (.ics)'],
    ['zh', '校历数据暂不可用', '登录后可导出课表 (.ics)'],
  ] as const)(
    'wraps complete %s public hints at twenty columns',
    (language, unavailable, loginHint) => {
      setLanguage(language);
      try {
        const lines = renderSchedule({ mode: 'public', publicWindow: null }, new Date(), 100, 20);
        const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

        expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
        expect(text).toContain(unavailable.replace(/\s/g, ''));
        expect(text).toContain(loginHint.replace(/\s/g, ''));
      } finally {
        setLanguage('en');
      }
    },
  );

  it('shows a loading hint while publicWindow is undefined', () => {
    const out = stripAnsi(renderSchedule({ mode: 'public' }, new Date()).join('\n'));
    expect(out.trim().length).toBeGreaterThan(0);
  });

  it('shows the unavailable hint when publicWindow is null', () => {
    const out = stripAnsi(
      renderSchedule({ mode: 'public', publicWindow: null }, new Date()).join('\n'),
    );
    expect(out).toContain('Academic calendar not available yet');
  });

  it('shows the on-break state', () => {
    const state = {
      mode: 'public' as const,
      publicWindow: { status: 'onBreak' as const, breakTitle: '暑假' },
    };
    const out = stripAnsi(renderSchedule(state, new Date()).join('\n'));
    expect(out).toContain('On break');
    expect(out).toContain('暑假');
  });

  it.each([
    ['en', 'Summer research and teaching recess', 'On break · Summer research and teaching recess'],
    ['zh', '暑期科研与教学实践假期', '假期中 · 暑期科研与教学实践假期'],
  ] as const)(
    'wraps the complete %s break heading at twenty columns',
    (language, breakTitle, expected) => {
      setLanguage(language);
      try {
        const lines = renderSchedule(
          {
            mode: 'public',
            publicWindow: { status: 'onBreak', breakTitle },
          },
          new Date(),
          100,
          20,
        );
        const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

        expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
        expect(text).toContain(expected.replace(/\s/g, ''));
      } finally {
        setLanguage('en');
      }
    },
  );

  it('shows term/week and a progress bar when nextBreakStart is known', () => {
    const state = {
      mode: 'public' as const,
      publicWindow: {
        status: 'inTerm' as const,
        academicYear: '2026-2027',
        semester: '1' as const,
        weekOneMonday: '2026-09-14',
        currentWeek: 3,
        nextBreakStart: '2027-01-13',
        nextBreakTitle: '寒假',
      },
    };
    const out = stripAnsi(renderSchedule(state, campusDateTime('2026-10-01', '00:00')).join('\n'));
    expect(out).toContain('2026-2027');
    expect(out).toContain('Term 1');
    expect(out).toContain('Week 3');
    expect(out).toContain('days until');
  });

  it.each([
    [
      'en',
      'Winter break',
      ['2026-2027 · Term 1 · Week 3', 'Week 3/17', '104 days until Winter break'],
    ],
    ['zh', '寒假', ['2026-2027学年 · 第一学期 · 第 3 周', '第 3/17 周', '距离寒假还有 104 天']],
  ] as const)(
    'fits the complete %s term summary within twenty columns',
    (language, breakTitle, expected) => {
      setLanguage(language);
      try {
        const lines = renderSchedule(
          {
            mode: 'public',
            publicWindow: {
              status: 'inTerm',
              academicYear: '2026-2027',
              semester: '1',
              weekOneMonday: '2026-09-14',
              currentWeek: 3,
              nextBreakStart: '2027-01-13',
              nextBreakTitle: breakTitle,
            },
          },
          campusDateTime('2026-10-01', '00:00'),
          100,
          20,
        );
        const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

        expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
        expect(lines.some((line) => /[█░]/u.test(stripAnsi(line)))).toBe(true);
        for (const value of expected) expect(text).toContain(value.replace(/\s/g, ''));
      } finally {
        setLanguage('en');
      }
    },
  );

  it('groups the term heading, progress bar, and countdown as one block with no blank lines inside it', () => {
    const state: ScheduleViewState = {
      mode: 'public',
      publicWindow: {
        status: 'inTerm',
        academicYear: '2026-2027',
        semester: '1',
        weekOneMonday: '2026-09-14',
        currentWeek: 3,
        nextBreakStart: '2027-01-13',
        nextBreakTitle: '寒假',
      },
    };
    const lines = renderSchedule(state, campusDateTime('2026-10-01', '00:00')).map((l) =>
      stripAnsi(l),
    );
    const headingIndex = lines.findIndex((l) => l.includes('2026-2027'));
    const barIndex = lines.findIndex((l) => /\d+\/\d+/.test(l));
    expect(lines[headingIndex + 1]?.trim()).not.toBe('');
    expect(barIndex).toBeGreaterThan(headingIndex);
  });

  it('shows term/week without a progress bar when nextBreakStart is unknown', () => {
    const state = {
      mode: 'public' as const,
      publicWindow: {
        status: 'inTerm' as const,
        academicYear: '2026-2027',
        semester: '1' as const,
        weekOneMonday: '2026-09-14',
        currentWeek: 3,
      },
    };
    expect(() => renderSchedule(state, campusDateTime('2026-10-01', '00:00'))).not.toThrow();
  });

  it('renders the login action field', () => {
    const publicField = new ListField({
      title: 'x',
      options: [{ value: 'login', label: 'Log in' }],
    });
    const out = stripAnsi(renderSchedule({ mode: 'public', publicField }, new Date()).join('\n'));
    expect(out).toContain('Log in');
  });

  it.each([
    ['en', 'Schedule', 'Log in to see my timetable'],
    ['zh', '课表', '登录查看我的完整个人课表'],
  ] as const)(
    'fits the complete %s public login action within twenty columns',
    (language, title, label) => {
      setLanguage(language);
      try {
        const publicField = new ListField({ title, options: [{ value: 'login', label }] });
        const lines = renderSchedule(
          {
            mode: 'public',
            publicWindow: null,
            publicField,
          },
          new Date(),
          100,
          20,
        );
        const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

        expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
        expect(text).toContain(label.replace(/\s/g, ''));
      } finally {
        setLanguage('en');
      }
    },
  );

  it('never collapses a multi-line renderer output into one array entry', () => {
    const publicField = new ListField({
      title: 'x',
      options: [{ value: 'login', label: 'Log in' }],
    });
    const state = {
      mode: 'public' as const,
      publicWindow: {
        status: 'inTerm' as const,
        academicYear: '2026-2027',
        semester: '1' as const,
        weekOneMonday: '2026-09-14',
        currentWeek: 3,
        nextBreakStart: '2027-01-13',
        nextBreakTitle: '寒假',
      },
      publicUpcoming: [
        {
          date: '10-01',
          time: '',
          title: 'National Day',
          location: 'TBD',
          description: '',
          startDate: new Date('2026-10-01'),
          recurring: true,
          uid: 'nd-1',
        },
      ] as Event[],
      publicField,
    };
    for (const line of renderSchedule(state, campusDateTime('2026-10-01', '00:00'))) {
      expect(line).not.toContain('\n');
    }
  });
});

describe('termProgress', () => {
  it('is the share of the term already gone, and undefined without a known end', async () => {
    const { termProgress } = await import('./schedule-render.js');
    const window = {
      status: 'inTerm',
      academicYear: '2026-2027',
      semester: '1',
      weekOneMonday: '2026-09-07',
      currentWeek: 5,
      nextBreakStart: '2026-12-21',
    } as unknown as Parameters<typeof termProgress>[0];
    const term = termProgress(window);
    expect(term?.progress).toBeGreaterThan(0.2);
    expect(term?.progress).toBeLessThan(0.5);
    expect(term?.weeks).toBe(15);
    expect(termProgress(null)).toBeUndefined();
    expect(termProgress({ status: 'onBreak', breakTitle: 'Winter' })).toBeUndefined();
  });
});

describe('examFor', () => {
  const detailsFixture: CourseDetails = {
    courseCode: null,
    credits: null,
    totalHours: null,
    hours: [],
    assessment: null,
    nature: null,
    category: null,
    teachingMode: null,
    retake: false,
  };
  const exam = (o: Partial<StudentExam>): StudentExam => ({
    courseCode: null,
    courseName: 'Accounting',
    examName: null,
    timeText: null,
    start: null,
    end: null,
    location: null,
    campus: null,
    seat: null,
    assessment: null,
    ...o,
  });
  const base: TimetableMeeting = {
    sourceId: null,
    courseName: 'Accounting II ',
    teacherNames: [],
    location: null,
    weekday: 1,
    startPeriod: 1,
    endPeriod: 2,
    weeks: [1],
    kind: 'regular',
  };
  const now = new Date('2026-12-05T00:00:00Z');

  it('matches by course code when both sides have one, ignoring a different name', () => {
    const coded = { ...base, details: { ...detailsFixture, courseCode: '201' } };
    const midterm = exam({
      courseCode: '201',
      start: new Date('2026-11-01T01:00:00Z'),
      end: new Date('2026-11-01T03:00:00Z'),
    });
    const final = exam({
      courseCode: '201',
      start: new Date('2027-01-15T01:00:00Z'),
      end: new Date('2027-01-15T03:00:00Z'),
    });
    expect(examFor([midterm, final, exam({ courseCode: '999' })], coded, now)).toBe(final);
    expect(examFor([midterm], coded, now)).toBe(midterm);
  });

  it('falls back to the trimmed course name', () => {
    const named = exam({ courseName: 'Accounting II' });
    expect(examFor([exam({}), named], base, now)).toBe(named);
    expect(examFor(undefined, base, now)).toBeUndefined();
  });
});
