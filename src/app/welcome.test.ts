import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as OsModule from 'os';

const home = vi.hoisted(() => ({ dir: '' }));
vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof OsModule>();
  return { ...actual, homedir: () => home.dir || actual.homedir() };
});
import { Welcome } from './welcome.js';
import { needsOnboarding } from '../config/preferences.js';
import { setLanguage, t } from '../i18n/index.js';
import { stripAnsi } from '../core/text.js';

let dir: string;
let previous: string | undefined;
const previousIcons = process.env['NBTCA_ICON_MODE'];

beforeEach(() => {
  previous = process.env['XDG_CONFIG_HOME'];
  dir = mkdtempSync(join(tmpdir(), 'nbtca-welcome-'));
  process.env['XDG_CONFIG_HOME'] = dir;
  home.dir = dir;
  delete process.env['NBTCA_ICON_MODE'];
  setLanguage('zh');
});

afterEach(() => {
  if (previous === undefined) delete process.env['XDG_CONFIG_HOME'];
  else process.env['XDG_CONFIG_HOME'] = previous;
  home.dir = '';
  if (previousIcons === undefined) delete process.env['NBTCA_ICON_MODE'];
  else process.env['NBTCA_ICON_MODE'] = previousIcons;
  rmSync(dir, { recursive: true, force: true });
  setLanguage('en');
});

describe('Welcome', () => {
  it('runs once: language, icons, then tips, and saves both choices', () => {
    expect(needsOnboarding()).toBe(true);
    const welcome = new Welcome();
    expect(stripAnsi(welcome.render(80, 20).join('\n'))).toContain('界面语言');

    welcome.handleKey('\x1b[B');
    expect(welcome.handleKey('\r')).toBe(false);
    expect(stripAnsi(welcome.render(80, 20).join('\n'))).toContain(t().welcome.icons);

    welcome.handleKey('\x1b[B');
    expect(welcome.handleKey('\r')).toBe(false);
    const tips = stripAnsi(welcome.render(80, 20).join('\n'));
    expect(tips).toContain(t().welcome.tipSearch);

    expect(welcome.handleKey('\r')).toBe(true);
    const prefs = JSON.parse(readFileSync(join(dir, 'nbtca', 'preferences.json'), 'utf-8')) as {
      iconMode: string;
    };
    expect(prefs.iconMode).toBe('ascii');
    expect(JSON.parse(readFileSync(join(dir, 'nbtca', 'language.json'), 'utf-8'))).toEqual({
      language: 'en',
    });
    expect(needsOnboarding()).toBe(false);
  });

  it('Esc skips and still records that the welcome was seen', () => {
    expect(new Welcome().handleKey('\x1b')).toBe(true);
    expect(existsSync(join(dir, 'nbtca', 'preferences.json'))).toBe(true);
    expect(needsOnboarding()).toBe(false);
  });
});

describe('needsOnboarding', () => {
  it('treats settings in the legacy ~/.nbtca directory as an existing user', async () => {
    const { mkdirSync, writeFileSync } = await import('fs');
    mkdirSync(join(dir, '.nbtca'), { recursive: true });
    writeFileSync(join(dir, '.nbtca', 'language.json'), '{"language":"zh"}');
    expect(needsOnboarding()).toBe(false);
  });
});
