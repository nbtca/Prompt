import { beforeAll, describe, expect, it } from 'vitest';
import { renderDocs, type DocsViewState } from './docs-render.js';
import type { DocsHubItem } from './docs-hub-render.js';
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

const items: DocsHubItem[] = [
  { value: 'r', label: 'Printing', recent: true, summary: 'Where to print.', contents: [] },
  {
    value: 'guide',
    label: 'Guide',
    recent: false,
    count: 12,
    contents: [
      { title: 'Mail', summary: 'Set up campus mail.' },
      { title: 'Vpn Setup', summary: '', guessed: true },
    ],
  },
  {
    value: 'archived',
    label: '归档',
    recent: false,
    count: 167,
    contents: Array.from({ length: 30 }, (_, index) => ({
      title: String(2030 - index),
      summary: String(index),
    })),
  },
];

function hub(selected: number, over: Partial<DocsViewState> = {}) {
  const sectionsField = new ListField({
    options: items.map(({ value, label }) => ({ value, label })),
    initialIndex: selected,
  });
  return (bodyRows: number, cols: number): string[] =>
    renderDocs({ mode: 'sections', hubItems: items, sectionsField, ...over }, cols, bodyRows).map(
      stripAnsi,
    );
}

describe('docs hub', () => {
  it('names what each section holds, and leaves out titles guessed from file names', () => {
    const lines = hub(1)(19, 80);
    expect(lines.find((line) => line.includes('Guide'))).toMatch(/→ Guide +12 {3}Mail$/);
    expect(lines.find((line) => line.includes('Printing'))).toContain('Recently read');
    expect(lines.at(-1)).toContain('[s] Search documents');
  });

  it('lists the selected section beside the sections in a wide window', () => {
    const guide = hub(1)(30, 120).join('\n');
    expect(guide).toContain('Set up campus mail.');
    expect(guide).toContain('Vpn Setup');
    expect(hub(2)(30, 120).join('\n')).not.toContain('Set up campus mail.');
    expect(hub(0)(30, 120).join('\n')).toContain('Where to print.');
  });

  it('fills the width beside a preview, so no picture is drawn over it', () => {
    const panes = hub(1)(20, 120).filter((line) => line.includes('│'));
    expect(panes.length).toBeGreaterThan(5);
    expect(new Set(panes.map(visualWidth))).toEqual(new Set([117]));
  });

  it('keeps the same height whichever item is selected', () => {
    expect(hub(1)(35, 120)).toHaveLength(hub(2)(35, 120).length);
  });

  it.each([
    [3, 20],
    [6, 20],
    [12, 40],
    [8, 100],
    [35, 120],
  ])('fits %i rows and %i columns with the cursor in view', (bodyRows, cols) => {
    const lines = hub(2)(bodyRows, cols);
    expect(lines.length).toBeLessThanOrEqual(bodyRows);
    expect(Math.max(...lines.map(visualWidth))).toBeLessThanOrEqual(cols);
    expect(lines.filter((line) => line.includes('→'))).toHaveLength(1);
  });

  it('opens with the shared offline notice when the list is stale', () => {
    expect(hub(0, { stale: true })(30, 80).slice(0, 2)).toEqual(offlineNotice(80).map(stripAnsi));
  });
});
