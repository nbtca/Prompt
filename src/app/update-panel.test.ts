import { beforeEach, describe, expect, it, vi } from 'vitest';
import { stripAnsi } from '../core/text.js';
import type * as UpdateNoticeModule from '../features/update-notice.js';

const notice = vi.hoisted((): { value: unknown } => ({ value: undefined }));
const releases = vi.hoisted((): { value: unknown } => ({ value: undefined }));
const skip = vi.hoisted(() => vi.fn());
const npx = vi.hoisted(() => ({ value: false }));

vi.mock('../features/update-notice.js', async (original) => ({
  ...(await original<typeof UpdateNoticeModule>()),
  peekUpdateNotice: () => notice.value,
  peekReleases: () => releases.value,
  loadReleases: () => Promise.resolve(releases.value),
  skipVersion: skip,
  runsFromNpx: () => npx.value,
}));

const { UpdatePanel, updateBadge } = await import('./update-panel.js');
const { setLanguage } = await import('../i18n/index.js');
const { resetIconCache } = await import('../core/icons.js');

const available = { kind: 'available', current: '1.6.9', latest: '1.7.1', appearedAt: 0 } as const;
const notes = [
  {
    version: '1.7.1',
    publishedAt: '2026-12-05T00:00:00Z',
    changes: [{ kind: 'fix', text: 'keep the cursor on resize' }],
  },
  {
    version: '1.7.0',
    changes: [
      { kind: 'feat', text: 'remind you about updates' },
      { kind: 'fix', text: 'stop flicker' },
    ],
  },
];

beforeEach(() => {
  setLanguage('en');
  process.env['NBTCA_ICON_MODE'] = 'unicode';
  resetIconCache();
  notice.value = available;
  releases.value = notes;
  npx.value = false;
  skip.mockReset();
});

describe('updateBadge', () => {
  it('names the new version and the key that opens the panel', () => {
    expect(stripAnsi(updateBadge(available, 10_000) ?? '')).toBe('↑ v1.7.1 available · U');
  });

  it('says nothing when the copy is current', () => {
    expect(updateBadge({ kind: 'current', current: '1.6.9' })).toBeUndefined();
    notice.value = undefined;
    expect(updateBadge()).toBeUndefined();
  });
});

describe('UpdatePanel', () => {
  it('draws the versions between, then the changes grouped by kind with their version', () => {
    const panel = new UpdatePanel(vi.fn());
    const out = panel.render(72, 30, Date.now() + 5000).map(stripAnsi);
    expect(out[0]).toContain('Prompt v1.7.1 is out');
    expect(out.join('\n')).toMatch(/v1\.6\.9 ───○───● v1\.7\.1/);
    expect(out.join('\n')).toContain('2 versions behind');
    const text = out.join('\n');
    expect(text.indexOf('New')).toBeLessThan(text.indexOf('Fixed'));
    expect(text).toMatch(/Remind you about updates v1\.7\.0/);
    expect(text).toMatch(/Keep the cursor on resize v1\.7\.1/);
    expect(text).toContain('Update now');
  });

  it('skips the version from the menu and confirms it', () => {
    const panel = new UpdatePanel(vi.fn());
    panel.handleKey('\x1b[B');
    panel.handleKey('\x1b[B');
    expect(panel.handleKey('\r')).toBeUndefined();
    expect(skip).toHaveBeenCalledWith('1.7.1');
    expect(panel.render(72, 30).map(stripAnsi).join('\n')).toContain("won't be offered again");
  });

  it('hands install back to the app and closes on Esc', () => {
    const panel = new UpdatePanel(vi.fn());
    expect(panel.handleKey('\r')).toBe('install');
    expect(panel.handleKey('\x1b')).toBe('close');
  });

  it('offers no global install when running through npx', () => {
    npx.value = true;
    const out = new UpdatePanel(vi.fn()).render(72, 30).map(stripAnsi).join('\n');
    expect(out).not.toContain('Update now');
    expect(out).toContain('npx @nbtca/prompt@latest');
  });

  it('cuts long notes to the room it has and says how many are left', () => {
    releases.value = [
      {
        version: '1.7.1',
        changes: Array.from({ length: 20 }, (_, i) => ({ kind: 'feat', text: `change ${i}` })),
      },
    ];
    const out = new UpdatePanel(vi.fn()).render(72, 14).map(stripAnsi);
    expect(out.length).toBeLessThanOrEqual(14);
    expect(out.join('\n')).toMatch(/\d+ more changes/);
  });
});
