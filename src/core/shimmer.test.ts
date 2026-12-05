import { afterEach, describe, expect, it } from 'vitest';
import chalk from 'chalk';
import { shimmer, shimmerIntensity, SHIMMER_PERIOD_MS } from './shimmer.js';
import { stripAnsi } from './text.js';

describe('shimmer', () => {
  const level = chalk.level;
  afterEach(() => {
    chalk.level = level;
  });

  it('peaks at the front, trails off behind it, and drops fast ahead of it', () => {
    expect(shimmerIntensity(5, 5)).toBe(1);
    expect(shimmerIntensity(4, 5)).toBeGreaterThan(shimmerIntensity(1, 5));
    expect(shimmerIntensity(9, 5)).toBe(0);
    expect(shimmerIntensity(0, 20)).toBe(0);
  });

  it('keeps the text and changes only its colours over time', () => {
    chalk.level = 3;
    const early = shimmer('加载中...', 200);
    const later = shimmer('加载中...', 200 + SHIMMER_PERIOD_MS / 3);
    expect(stripAnsi(early)).toBe('加载中...');
    expect(early).not.toBe(later);
  });

  it('leaves text alone below truecolor', () => {
    chalk.level = 2;
    expect(shimmer('Loading', 300)).toBe('Loading');
  });
});
