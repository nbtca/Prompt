import { describe, expect, it } from 'vitest';
import { dueReminders, notificationSequence } from './remind.js';
import type { AgendaItem } from './today.js';

const at = (iso: string): Date => new Date(iso);
const item = (o: Partial<AgendaItem>): AgendaItem => ({
  kind: 'class',
  title: 'Calculus',
  location: '3-201',
  start: at('2026-09-07T08:00:00+08:00'),
  end: at('2026-09-07T08:45:00+08:00'),
  allDay: false,
  ...o,
});

describe('dueReminders', () => {
  it('announces each item once, inside the lead window', () => {
    const items = [item({})];
    const announced = new Set<string>();
    expect(dueReminders(items, at('2026-09-07T07:40:00+08:00'), 10, announced)).toEqual([]);
    expect(dueReminders(items, at('2026-09-07T07:51:00+08:00'), 10, announced)).toHaveLength(1);
    expect(dueReminders(items, at('2026-09-07T07:55:00+08:00'), 10, announced)).toEqual([]);
  });

  it('skips all-day events and items already under way', () => {
    const announced = new Set<string>();
    const now = at('2026-09-07T08:05:00+08:00');
    expect(
      dueReminders([item({}), item({ kind: 'event', allDay: true })], now, 10, announced),
    ).toEqual([]);
  });
});

describe('notificationSequence', () => {
  it('uses OSC 9 by default and OSC 777 on VTE terminals', () => {
    expect(notificationSequence('Class soon', 'Calculus', {})).toBe(
      '\u001b]9;Class soon: Calculus\u0007',
    );
    expect(notificationSequence('Class soon', 'Calculus', { VTE_VERSION: '7600' })).toBe(
      '\u001b]777;notify;Class soon;Calculus\u0007',
    );
  });

  it('wraps the sequence for tmux passthrough', () => {
    const out = notificationSequence('Class soon', 'Calculus', { TMUX: '/tmp/tmux-1/default,1,0' });
    expect(out.startsWith('\u001bPtmux;\u001b\u001b]9;')).toBe(true);
    expect(out.endsWith('\u001b\\')).toBe(true);
  });

  it('strips control characters and separators that could break out of the sequence', () => {
    const out = notificationSequence('T', 'a\u001b]0;pwned\u0007;b', {});
    expect(out).toBe('\u001b]9;T: a ]0 pwned  b\u0007');
  });
});
