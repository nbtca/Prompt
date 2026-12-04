import chalk from 'chalk';
import { blend, terminalColors, type Rgb } from './palette.js';
import { pickIcon } from './icons.js';

export const SCANNER_FRAME_MS = 40;
const HOLD_START = 30;
const HOLD_END = 9;
const BRAND: Rgb = [14, 165, 233];
const DARK: Rgb = [30, 32, 40];

/** Where the head sits on a given frame: a sweep out, a short hold, a sweep back, a longer hold. */
export function scannerHead(
  frame: number,
  width: number,
): { head: number; forward: boolean; holding: boolean } {
  const travel = Math.max(1, width - 1);
  const cycle = HOLD_START + travel + HOLD_END + travel;
  const step = ((frame % cycle) + cycle) % cycle;
  if (step < HOLD_START) return { head: 0, forward: true, holding: true };
  if (step < HOLD_START + travel)
    return { head: step - HOLD_START + 1, forward: true, holding: false };
  if (step < HOLD_START + travel + HOLD_END) return { head: travel, forward: false, holding: true };
  return {
    head: travel - (step - HOLD_START - travel - HOLD_END) - 1,
    forward: false,
    holding: false,
  };
}

/** How bright each cell is: full at the head, a bloom just behind, then a trail that halves every two cells. */
export function scannerLevels(frame: number, width: number): number[] {
  const { head, forward, holding } = scannerHead(frame, width);
  return Array.from({ length: width }, (_, cell) => {
    const behind = forward ? head - cell : cell - head;
    if (behind === 0) return 1;
    if (behind < 0 || holding) return 0;
    return behind === 1 ? 0.9 : 0.65 ** (behind - 1);
  });
}

/**
 * A row of cells with a bright head sweeping across and fading behind it, all shades of one colour.
 * Below truecolor it keeps the moving head and drops the trail.
 */
export function scanner(at: number, width = 8, color: Rgb = BRAND): string {
  const levels = scannerLevels(Math.floor(at / SCANNER_FRAME_MS), width);
  const lit = pickIcon('■', '#');
  const idle = pickIcon('⬝', '.');
  if (chalk.level < 3) {
    return levels.map((level) => (level === 1 ? chalk.cyan(lit) : chalk.gray(idle))).join('');
  }
  const bg = terminalColors()?.bg ?? DARK;
  return levels
    .map((level) =>
      level > 0.12
        ? chalk.rgb(...blend(color, bg, Math.min(1, level)))(lit)
        : chalk.rgb(...blend(color, bg, 0.22))(idle),
    )
    .join('');
}
