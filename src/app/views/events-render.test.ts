import { describe, it, expect, beforeAll } from 'vitest';
import { renderEvents, type EventsViewState } from './events-render.js';
import { ListField } from '../fields/list-field.js';
import { TextField } from '../fields/text-field.js';
import { setLanguage } from '../../i18n/index.js';
import { resetIconCache } from '../../core/icons.js';
import { stripAnsi, visualWidth } from '../../core/text.js';

beforeAll(() => {
  setLanguage('en');
  process.env['NBTCA_ICON_MODE'] = 'unicode';
  resetIconCache();
});

describe('renderEvents', () => {
  it('loading mode shows a loading hint', () => {
    const out = stripAnsi(renderEvents({ mode: 'loading' }, new Date()).join('\n'));
    expect(out.trim().length).toBeGreaterThan(0);
  });

  it.each([
    ['en', 'loading', 'Loading event calendar...', 2],
    ['en', 'heatmap', 'No upcoming events', 2],
    ['zh', 'loading', '正在获取活动日历...', 2],
    ['zh', 'heatmap', '近期暂无活动安排', 1],
  ] as const)(
    'wraps the complete %s %s status within twenty columns',
    (language, mode, expected, rows) => {
      setLanguage(language);
      try {
        const state: EventsViewState = mode === 'loading' ? { mode } : { mode, heatmapBuckets: [] };
        const lines = renderEvents(state, new Date(), 3, 20);
        const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

        expect(lines).toHaveLength(rows);
        expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
        expect(text).toBe(expected.replace(/\s/g, ''));
      } finally {
        setLanguage('en');
      }
    },
  );
});

describe('renderEvents — list/detail/search/error modes', () => {
  it('list mode shows the list field', () => {
    const listField = new ListField({
      title: 'Events',
      options: [{ value: '0', label: 'Hackathon' }],
    });
    const out = stripAnsi(renderEvents({ mode: 'list', listField }, new Date()).join('\n'));
    expect(out).toContain('Hackathon');
  });

  it.each([
    ['Upcoming events', 'International innovation and entrepreneurship competition', 'Tomorrow'],
    ['近期活动', '国际创新创业项目成果展示交流活动', '明天'],
  ])('fits a complete list option within six rows and twenty columns', (title, label, hint) => {
    const listField = new ListField({
      title,
      options: [{ value: 'event', label, hint }],
    });
    const lines = renderEvents({ mode: 'list', listField }, new Date(), 6, 20);
    const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

    expect(lines.length).toBeLessThanOrEqual(6);
    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toContain(label.replace(/\s/g, ''));
    expect(text).toContain(hint);
    expect(lines.filter((line) => /[→>]/u.test(stripAnsi(line)))).toHaveLength(1);
  });

  it('detail mode shows the event title and the action list', () => {
    const detailField = new ListField({
      title: 'Hackathon',
      options: [{ value: 'export', label: 'Export .ics' }],
    });
    const out = stripAnsi(
      renderEvents(
        {
          mode: 'detail',
          detailField,
          detailTitle: 'Hackathon',
          detailMeta: '03-25  ·  Main Hall',
          detailDescription: 'Bring a laptop.',
        },
        new Date(),
      ).join('\n'),
    );
    expect(out).toContain('Hackathon');
    expect(out).toContain('Bring a laptop.');
  });

  it.each([
    ['Actions', 'Export this event to an iCalendar file'],
    ['操作', '将这个活动导出为个人日历文件'],
  ])('fits a complete detail action within ten rows and twenty columns', (title, label) => {
    const detailField = new ListField({
      title,
      options: [{ value: 'export', label }],
    });
    const lines = renderEvents(
      {
        mode: 'detail',
        detailField,
        detailTitle: 'Hackathon',
        detailMeta: '03-25',
        detailDescription: 'Bring a laptop.',
      },
      new Date(),
      10,
      20,
    );
    const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

    expect(lines.length).toBeLessThanOrEqual(10);
    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text).toContain(label.replace(/\s/g, ''));
    expect(lines.filter((line) => /[→>]/u.test(stripAnsi(line)))).toHaveLength(1);
  });

  it.each([
    [
      'International innovation and entrepreneurship competition',
      '2026-10-01 09:30 · International Innovation Center',
      'Bring a laptop and prepare a complete project presentation for the review panel.',
      'The calendar file was exported successfully.',
    ],
    [
      '国际创新创业项目成果展示交流活动',
      '2026-10-01 09:30 · 国际创新中心报告厅',
      '请携带电脑并准备完整的项目成果展示材料供评审小组审阅。',
      '日历文件已经成功导出到下载目录。',
    ],
  ])('wraps complete detail context within twenty columns', (title, meta, description, status) => {
    const detailField = new ListField({
      title: 'Actions',
      options: [{ value: 'back', label: 'Back' }],
    });
    const lines = renderEvents(
      {
        mode: 'detail',
        detailField,
        detailTitle: title,
        detailMeta: meta,
        detailDescription: description,
        statusMessage: status,
      },
      new Date(),
      40,
      20,
    );
    const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

    expect(lines.length).toBeLessThanOrEqual(40);
    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    for (const value of [title, meta, description, status]) {
      expect(text).toContain(value.replace(/\s/g, ''));
    }
    expect(text).toContain('Back');
  });

  it('keeps the detail action reachable when wrapped context exceeds a twelve-row body', () => {
    const detailField = new ListField({
      title: 'Actions',
      options: [{ value: 'back', label: 'Back' }],
    });
    const lines = renderEvents(
      {
        mode: 'detail',
        detailField,
        detailTitle: 'International innovation and entrepreneurship competition',
        detailMeta: '2026-10-01 09:30 · International Innovation Center',
        detailDescription:
          'Bring a laptop and prepare a complete project presentation for the review panel.',
        statusMessage: 'The calendar file was exported successfully.',
      },
      new Date(),
      12,
      20,
    );

    expect(lines.length).toBeLessThanOrEqual(12);
    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(stripAnsi(lines.join('\n'))).toContain('Back');
  });

  it('heatmap mode shows the full-year grid, split into one array entry per row', () => {
    const heatmapBuckets = [
      { date: '2026-07-14', count: 1 },
      { date: '2026-07-15', count: 0 },
    ];
    const lines = renderEvents({ mode: 'heatmap', heatmapBuckets }, new Date('2026-07-15'));
    for (const line of lines) {
      expect(line).not.toContain('\n');
    }
    expect(lines.length).toBeGreaterThan(10);
    expect(stripAnsi(lines.join('\n'))).toContain('Activity (Last 12 Months)');
  });

  it('passes the terminal width through to heatmap rendering', () => {
    const heatmapBuckets = [{ date: '2026-07-14', count: 1 }];
    const lines = renderEvents({ mode: 'heatmap', heatmapBuckets }, new Date('2026-07-15'), 19, 40);
    expect(lines.every((line) => visualWidth(stripAnsi(line)) <= 40)).toBe(true);
  });

  it('search mode renders the text field', () => {
    const searchField = new TextField({ message: 'Search events' });
    const out = stripAnsi(renderEvents({ mode: 'search', searchField }, new Date()).join('\n'));
    expect(out).toContain('Search events');
  });

  it.each([
    ['Search events by title', 'international-entrepreneurship-competition'],
    ['按活动标题搜索', '国际创新创业项目成果展示交流活动'],
  ])(
    'keeps the editable end of an events search query visible at twenty columns',
    (message, query) => {
      const searchField = new TextField({ message });
      searchField.handleKey(query);
      const lines = renderEvents({ mode: 'search', searchField }, new Date(), 5, 20);
      const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

      expect(lines.length).toBeLessThanOrEqual(5);
      expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
      expect(text).toContain(message.replace(/\s/g, ''));
      expect(text).toContain(Array.from(query).slice(-6).join(''));
      expect(lines.filter((line) => /[→>]/u.test(stripAnsi(line)))).toHaveLength(1);
    },
  );

  it('error mode shows the error message', () => {
    const out = stripAnsi(
      renderEvents({ mode: 'error', errorMessage: 'Broke' }, new Date()).join('\n'),
    );
    expect(out).toContain('Broke');
  });

  it.each([
    'The calendar service returned an unexpected network authentication error',
    '日历服务暂时无法完成网络身份验证请稍后重试',
  ])('wraps a complete error message within twenty columns', (message) => {
    const lines = renderEvents({ mode: 'error', errorMessage: message }, new Date(), 6, 20);
    const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

    expect(lines.length).toBeLessThanOrEqual(6);
    expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
    expect(text.startsWith(message.replace(/\s/g, ''))).toBe(true);
  });
});
