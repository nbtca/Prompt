import chalk from 'chalk';
import { blend, terminalColors, type Rgb } from './palette.js';

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export const SHIMMER_PERIOD_MS = 1600;
const HEAD = 3;
const TAIL = 10;
const PAD = 4;
const FALLBACK: { fg: Rgb; bg: Rgb } = { fg: [226, 232, 240], bg: [30, 32, 40] };

const smootherstep = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (6 * t - 15) + 10);
};

/** How lit a column is: a sharp leading edge and a long soft trail behind the sweep front. */
export function shimmerIntensity(column: number, front: number): number {
  const distance = front - column;
  return distance < 0 ? smootherstep(1 + distance / HEAD) : smootherstep(1 - distance / TAIL);
}

/**
 * Text with a band of light sweeping across it. The clock is shared, so every shimmer on screen moves
 * in step. The text never drops below half brightness, so it stays readable mid-sweep.
 */
export function shimmer(text: string, at = Date.now(), base?: Rgb): string {
  if (chalk.level < 3) return text;
  const colors = terminalColors() ?? FALLBACK;
  const peak = colors.fg;
  const rest = base ?? blend(colors.fg, colors.bg, 0.55);
  const cells = Array.from(GRAPHEMES.segment(text), ({ segment }) => segment);
  const travel = cells.length + PAD * 2 + TAIL;
  const front = ((at % SHIMMER_PERIOD_MS) / SHIMMER_PERIOD_MS) * travel - PAD;
  return cells
    .map((cell, column) =>
      cell.trim() ? chalk.rgb(...blend(peak, rest, shimmerIntensity(column, front)))(cell) : cell,
    )
    .join('');
}
