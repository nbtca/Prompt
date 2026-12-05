import { afterEach, describe, expect, it } from 'vitest';
import chalk from 'chalk';
import {
  blend,
  contrast,
  isLight,
  parseColorReplies,
  parseOscColor,
  readable,
  setTerminalColors,
} from './palette.js';
import { lightBackground, type } from './theme.js';

describe('color math', () => {
  it('blends per channel', () => {
    expect(blend([255, 255, 255], [0, 0, 0], 0.5)).toEqual([128, 128, 128]);
    expect(blend([10, 20, 30], [110, 120, 130], 0)).toEqual([110, 120, 130]);
  });

  it('tells light backgrounds from dark ones', () => {
    expect(isLight([250, 250, 245])).toBe(true);
    expect(isLight([30, 30, 46])).toBe(false);
  });

  it('measures WCAG contrast', () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 0);
    expect(contrast([120, 120, 120], [120, 120, 120])).toBeCloseTo(1, 5);
  });

  it('keeps a readable color and shifts an unreadable one only as far as needed', () => {
    expect(readable([0, 0, 0], [255, 255, 255], 4.5)).toEqual([0, 0, 0]);
    const lifted = readable([60, 60, 70], [30, 30, 46], 4.5);
    expect(contrast(lifted, [30, 30, 46])).toBeGreaterThanOrEqual(4.5);
    expect(lifted[0]).toBeLessThan(255);
  });
});

describe('terminal replies', () => {
  it('scales one to four hex digits per channel', () => {
    expect(parseOscColor('rgb:ffff/8080/0000')).toEqual([255, 128, 0]);
    expect(parseOscColor('rgb:f/8/0')).toEqual([255, 136, 0]);
    expect(parseOscColor('rgba:ff/ff/ff/ff')).toEqual([255, 255, 255]);
    expect(parseOscColor('#ffffff')).toBeUndefined();
  });

  it('reads both replies with either terminator and notices the DA1 answer', () => {
    const replies = '\x1b]10;rgb:eeee/eeee/eeee\x07\x1b]11;rgb:1e1e/1e1e/2e2e\x1b\\\x1b[?62;22c';
    expect(parseColorReplies(replies)).toEqual({
      fg: [238, 238, 238],
      bg: [30, 30, 46],
      done: true,
    });
    expect(parseColorReplies('\x1b]11;rgb:00/00/00\x07').done).toBe(false);
  });
});

describe('derived tones', () => {
  const level = chalk.level;
  afterEach(() => {
    setTerminalColors(undefined);
    chalk.level = level;
  });

  it('keep the fixed palette when the terminal did not answer', () => {
    chalk.level = 3;
    expect(type.hint('x')).toBe('x');
    expect(lightBackground()).toBe(false);
  });

  it('mix secondary text from the terminal colors, readable on its background', () => {
    chalk.level = 3;
    setTerminalColors({ fg: [36, 41, 47], bg: [255, 255, 255] });
    expect(lightBackground()).toBe(true);
    const match = /\x1b\[38;2;(\d+);(\d+);(\d+)m/.exec(type.hint('x'));
    expect(match).not.toBeNull();
    const hint = [Number(match?.[1]), Number(match?.[2]), Number(match?.[3])] as const;
    expect(contrast(hint, [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
  });
});
