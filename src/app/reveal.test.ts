import { describe, expect, it } from 'vitest';
import chalk from 'chalk';
import { revealDuration, revealFrame } from './reveal.js';
import { stripAnsi } from '../core/text.js';

const frame = ['header', 'a', 'b', 'c', 'd', 'e', 'f', 'footer'];

describe('revealFrame', () => {
  it('leaves the header and footer alone and blanks rows below the edge', () => {
    const out = revealFrame(frame, 1, 7, 0, '-');
    expect(out[0]).toBe('header');
    expect(out[7]).toBe('footer');
    expect(out.slice(1, 7)).toEqual(['-', '-', '-', '-', '-', '-']);
  });

  it('draws rows just behind the edge in gray and settles the ones above it', () => {
    const level = chalk.level;
    chalk.level = 3;
    try {
      const colored = frame.map((line) => chalk.red(line));
      // Six body rows plus three soft rows: at 2/3 of the duration the edge sits at row 6.
      const out = revealFrame(colored, 1, 7, (revealDuration(6) * 2) / 3, '-');
      expect(out.slice(1, 4)).toEqual(colored.slice(1, 4));
      for (const index of [4, 5, 6]) {
        expect(stripAnsi(out[index] ?? '')).toBe(frame[index]);
        expect(out[index]).not.toBe(colored[index]);
      }
    } finally {
      chalk.level = level;
    }
  });

  it('returns the frame untouched once the reveal is over', () => {
    expect(revealFrame(frame, 1, 7, revealDuration(6), '-')).toEqual(frame);
  });

  it('caps the duration so tall terminals do not wait longer', () => {
    expect(revealDuration(6)).toBeLessThan(revealDuration(18));
    expect(revealDuration(200)).toBe(revealDuration(400));
  });
});
