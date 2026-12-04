import { describe, it, expect } from 'vitest';
import { planAmbient, withAmbient, type AmbientSpec } from './ambient.js';
import { eventIconConference } from '../art/bitmaps.js';
import { stripAnsi, visualWidth } from '../core/text.js';

const body = Array.from(
  { length: 6 },
  (_, index) => `   line ${String(index)} of the page content ${'.'.repeat(30)}`,
);
const noon = new Date('2026-10-28T12:00:00');

const specs: [string, AmbientSpec][] = [
  ['sky', { kind: 'sky' }],
  ['mountain', { kind: 'mountain', progress: 0.4, weeks: 17 }],
  ['shelf', { kind: 'shelf' }],
  ['emblem', { kind: 'emblem' }],
  ['icon', { kind: 'icon', icon: eventIconConference }],
  [
    'stars',
    {
      kind: 'stars',
      stars: [{ at: noon.getTime() - 86_400_000, kind: 'repair', seed: 3 }],
      icon: eventIconConference,
      legend: 'The past year of events',
    },
  ],
];

describe('withAmbient', () => {
  it.each(specs)('draws the %s in a big window without disturbing the content', (_name, spec) => {
    const lines = withAmbient(body, spec, 120, 38, noon);
    expect(lines.length).toBeGreaterThan(body.length);
    expect(lines.length).toBeLessThanOrEqual(38);
    expect(lines.every((line) => visualWidth(line) <= 120)).toBe(true);
    expect(lines.map((line) => stripAnsi(line).trimEnd()).join('\n')).toContain(
      'line 5 of the page content',
    );
  });

  it.each(specs)(
    'leaves the %s out when the content fills an ordinary 80 x 24 window',
    (_name, spec) => {
      const full = Array.from(
        { length: 17 },
        (_, index) => `   line ${String(index)} ${'.'.repeat(50)}`,
      );
      expect(withAmbient(full, spec, 80, 19, noon)).toEqual(full);
    },
  );

  it('lays a scene under the content as a panorama when enough rows are free', () => {
    const lines = withAmbient(body, { kind: 'sky' }, 120, 38, noon);
    expect(lines.slice(0, body.length)).toEqual(body);
    expect(lines[body.length]).toBe('');
    expect(lines.length).toBe(38);
    const art = lines.filter((line) => line.trim() !== '').slice(body.length);
    expect(art.length).toBeLessThanOrEqual(14);
    expect(Math.max(...art.map(visualWidth))).toBeGreaterThan(100);
  });

  it('puts a scene beside the content when too few rows remain below it', () => {
    const tall = Array.from(
      { length: 24 },
      (_, index) => `   row ${String(index)} ${'.'.repeat(40)}`,
    );
    const lines = withAmbient(tall, { kind: 'sky' }, 120, 30, noon);
    expect(lines.length).toBeLessThanOrEqual(30);
    expect(visualWidth(lines[0] ?? '')).toBeGreaterThan(visualWidth(tall[0] ?? ''));
  });

  it('writes the star legend under a star map, and shows the icon beside short content', () => {
    const stars = specs.find(([name]) => name === 'stars')?.[1];
    if (!stars) throw new Error('missing stars spec');
    const below = withAmbient(body, stars, 120, 38, noon);
    expect(stripAnsi(below.at(-1) ?? '')).toBe('   The past year of events');
    const beside = withAmbient(body, stars, 120, 9, noon).map(stripAnsi);
    expect(beside.some((line) => line.includes('The past year'))).toBe(false);
    expect(beside.length).toBeGreaterThanOrEqual(body.length);
  });

  it('reuses the picture for the same window and minute', () => {
    const first = withAmbient(body, { kind: 'sky' }, 120, 38, noon);
    const second = withAmbient(body, { kind: 'sky' }, 120, 38, new Date(noon.getTime() + 20_000));
    expect(second).toEqual(first);
  });

  it('grows the picture with the space, up to a strip along the bottom', () => {
    const drawn = (lines: string[]) => lines.filter((line) => line.trim() !== '').length;
    const small = withAmbient(body, { kind: 'sky' }, 100, 16, noon);
    const large = withAmbient(body, { kind: 'sky' }, 120, 38, noon);
    const huge = withAmbient(body, { kind: 'sky' }, 120, 80, noon);
    expect(drawn(large)).toBeGreaterThan(drawn(small));
    expect(drawn(huge)).toBe(drawn(large));
  });

  it('keeps the page untouched without a spec or without a measured window', () => {
    expect(withAmbient(body, undefined, 120, 38)).toEqual(body);
    expect(withAmbient(body, { kind: 'sky' }, Number.POSITIVE_INFINITY, 38)).toEqual(body);
  });

  it('is plain ASCII when the picture is drawn by tone', () => {
    const lines = withAmbient(body, { kind: 'sky' }, 120, 38, noon).map(stripAnsi);
    expect(lines.join('')).toMatch(/^[\x20-\x7e]*$/);
  });

  it('puts a cup of tea where the moon would go on a rest day', () => {
    const narrow = (spec: AmbientSpec) =>
      withAmbient(body, spec, 84, 12, noon).map(stripAnsi).join('\n');
    expect(narrow({ kind: 'sky', rest: true })).toContain(',---------.');
    expect(narrow({ kind: 'sky' })).not.toContain(',---------.');
    expect(withAmbient(body, { kind: 'sky', rest: true }, 120, 38, noon).length).toBeGreaterThan(
      body.length + 8,
    );
  });
});

describe('planAmbient', () => {
  const shelf: AmbientSpec = { kind: 'shelf' };

  it('keeps every page picture by default', () => {
    expect(planAmbient('home', { kind: 'sky' }, 'all')).toEqual({ kind: 'sky' });
    expect(planAmbient('docs', shelf, 'all')).toEqual(shelf);
  });

  it('keeps only Home when asked, and nothing when off', () => {
    expect(planAmbient('home', shelf, 'home')).toBeDefined();
    expect(planAmbient('docs', shelf, 'home')).toBeUndefined();
    expect(planAmbient('home', shelf, 'off')).toBeUndefined();
    expect(planAmbient('home', undefined, 'all')).toBeUndefined();
  });
});
