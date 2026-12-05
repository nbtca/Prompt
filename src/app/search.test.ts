import { beforeAll, describe, expect, it } from 'vitest';
import type { CalendarEvent } from '@nbtca/nbtcal';
import { GlobalSearch, searchAll, type SearchSources } from './search.js';
import { setLanguage, t } from '../i18n/index.js';
import { stripAnsi } from '../core/text.js';
import type { ListedDoc } from '../features/docs.js';

beforeAll(() => {
  setLanguage('en');
});

const now = new Date('2026-12-04T12:00:00+08:00');

function event(uid: string, title: string, start: string): CalendarEvent {
  const at = new Date(start);
  return {
    uid,
    title,
    start: at,
    end: new Date(at.getTime() + 3_600_000),
    isAllDay: false,
    recurring: false,
  } as CalendarEvent;
}

const events = [
  event('a', 'Linux study group', '2026-12-08T20:30:00+08:00'),
  event('b', 'Repair day', '2026-12-10T14:00:00+08:00'),
];

const sources: SearchSources = {
  calendar: { inRange: () => events },
  docs: [
    { name: 'linux.md', path: 'guide/linux.md', type: 'file', title: 'Linux basics', summary: '' },
    {
      name: 'wifi.md',
      path: 'repair/wifi.md',
      type: 'file',
      title: 'Wi-Fi',
      summary: 'Fix Linux Wi-Fi',
    },
  ] as ListedDoc[],
  timetable: {
    meetings: [
      { courseName: 'Operating Systems', location: 'Lab 3', teacherNames: ['Linus'] },
      { courseName: 'Operating Systems', location: 'Lab 3', teacherNames: ['Linus'] },
      { courseName: 'Calculus', location: 'A101', teacherNames: ['Gauss'] },
    ] as never,
  },
};

describe('searchAll', () => {
  it('matches events, docs, and courses and points each at its tab', () => {
    const hits = searchAll('lin', sources, now);
    expect(hits.map((hit) => hit.group)).toEqual(['events', 'docs', 'docs', 'courses']);
    expect(hits[0]?.target).toEqual({
      view: 'events',
      intent: { kind: 'event', uid: 'a', start: events[0]?.start.getTime() },
    });
    expect(hits[1]?.target).toEqual({
      view: 'docs',
      intent: { kind: 'doc', path: 'guide/linux.md' },
    });
    expect(hits[3]?.target).toEqual({
      view: 'schedule',
      intent: { kind: 'course', name: 'Operating Systems' },
    });
  });

  it('finds docs by the name of their section', () => {
    const withSections = {
      docs: [{ ...sources.docs?.[1], section: 'Repair' }] as SearchSources['docs'],
    };
    expect(searchAll('repair', withSections, now)).toMatchObject([
      { group: 'docs', label: 'Wi-Fi' },
    ]);
  });

  it('lists a course once even when it meets several times', () => {
    expect(searchAll('operating', sources, now)).toHaveLength(1);
  });

  it('ignores blank queries and missing sources', () => {
    expect(searchAll('  ', sources, now)).toEqual([]);
    expect(searchAll('linux', {}, now)).toEqual([]);
  });
});

describe('GlobalSearch', () => {
  function type(search: GlobalSearch, text: string) {
    let outcome: ReturnType<GlobalSearch['handleKey']>;
    for (const key of text) outcome = search.handleKey(key, 20);
    return search.handleKey('\r', 20) ?? outcome;
  }

  it('shows results, opens the selected one, and steps back to a new query', () => {
    const search = new GlobalSearch(() => sources);
    expect(type(search, 'repair')).toBeUndefined();
    const out = stripAnsi(search.render(80, 20).join('\n'));
    expect(out).toContain('Repair day');
    expect(out).toContain(t().search.groupEvents);

    expect(search.back()).toBe(true);
    expect(search.typing).toBe(true);
    type(search, 'calc');
    expect(search.handleKey('\r', 20)).toMatchObject({ group: 'courses' });
  });

  it('previews matches while typing and opens them with the down arrow', () => {
    const search = new GlobalSearch(() => sources);
    for (const key of 'repair') search.handleKey(key, 20);
    expect(search.typing).toBe(true);
    const preview = stripAnsi(search.render(80, 20).join('\n'));
    expect(preview).toContain('Repair day');
    expect(search.handleKey('\x1b[B', 20)).toBeUndefined();
    expect(search.typing).toBe(false);
  });

  it('says early when the typed query matches nothing', () => {
    const search = new GlobalSearch(() => sources);
    for (const key of 'zzz') search.handleKey(key, 20);
    expect(stripAnsi(search.render(80, 20).join('\n'))).toContain('No results for "zzz"');
  });

  it('says when nothing matched and keeps the query open', () => {
    const search = new GlobalSearch(() => sources);
    type(search, 'zzz');
    expect(search.typing).toBe(true);
    expect(stripAnsi(search.render(80, 20).join('\n'))).toContain('No results for "zzz"');
  });

  it('closes on Esc or an empty query, and notes when docs are not cached', () => {
    const search = new GlobalSearch(() => ({}));
    expect(stripAnsi(search.render(80, 20).join('\n'))).toContain(t().search.docsOffline);
    expect(search.handleKey('\x1b', 20)).toBe('close');
    expect(new GlobalSearch(() => ({})).handleKey('\r', 20)).toBe('close');
  });
});
