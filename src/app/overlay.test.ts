import { afterEach, describe, expect, it } from 'vitest';
import chalk from 'chalk';
import { layered } from './overlay.js';
import { setTerminalColors } from '../core/palette.js';
import { stripAnsi } from '../core/text.js';

describe('layered', () => {
  const level = chalk.level;
  afterEach(() => {
    setTerminalColors(undefined);
    chalk.level = level;
  });

  const page = Array.from({ length: 20 }, (_, index) => `   page line ${index}`);
  const panel = ['   Shortcuts', '', '   q  quit'];

  it('replaces the page when the terminal colours are unknown', () => {
    chalk.level = 3;
    expect(layered(page, panel, 100, 20)).toEqual(panel);
  });

  it('floats the panel over the sunken page a quarter of the way down', () => {
    chalk.level = 3;
    setTerminalColors({ fg: [230, 230, 230], bg: [30, 30, 46] });
    const lines = layered(page, panel, 100, 20).map(stripAnsi);
    expect(lines).toHaveLength(20);
    expect(lines[0]).toContain('page line 0');
    const top = lines.findIndex((line) => line.includes('Shortcuts'));
    expect(top).toBe(4);
    expect(lines.at(-1)).toContain('page line 19');
  });

  it('falls back when the panel is taller than the body', () => {
    chalk.level = 3;
    setTerminalColors({ fg: [230, 230, 230], bg: [30, 30, 46] });
    expect(layered(page, panel, 100, 3)).toEqual(panel);
  });
});
