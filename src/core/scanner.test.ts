import { afterEach, describe, expect, it } from 'vitest';
import chalk from 'chalk';
import { scanner, scannerHead, scannerLevels } from './scanner.js';
import { stripAnsi } from './text.js';

describe('scanner', () => {
  const level = chalk.level;
  afterEach(() => {
    chalk.level = level;
  });

  it('holds at the start, sweeps out, holds briefly at the end, and sweeps back', () => {
    expect(scannerHead(0, 8)).toEqual({ head: 0, forward: true, holding: true });
    expect(scannerHead(30, 8)).toMatchObject({ head: 1, forward: true, holding: false });
    expect(scannerHead(37, 8)).toMatchObject({ head: 7, holding: true, forward: false });
    expect(scannerHead(46, 8)).toMatchObject({ head: 6, forward: false, holding: false });
    expect(scannerHead(30 + 7 + 9 + 7, 8)).toEqual(scannerHead(0, 8));
  });

  it('fades the trail behind the head and shows nothing ahead of it', () => {
    const levels = scannerLevels(34, 8);
    expect(levels[5]).toBe(1);
    expect(levels[4]).toBe(0.9);
    expect(levels[3]).toBeCloseTo(0.65);
    expect(levels[2]).toBeCloseTo(0.4225);
    expect(levels[6]).toBe(0);
  });

  it('always draws the requested number of cells', () => {
    chalk.level = 3;
    expect(stripAnsi(scanner(1234, 8))).toHaveLength(8);
    chalk.level = 1;
    expect(stripAnsi(scanner(1234, 8))).toHaveLength(8);
  });
});
