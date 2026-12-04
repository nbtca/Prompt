import { stripAnsi } from '../core/text.js';
import { type } from '../core/theme.js';

export const REVEAL_FRAME_MS = 16;
export const REVEAL_MAX_MS = 160;
const ROW_MS = 8;
const SOFT_ROWS = 3;

export function revealDuration(rows: number): number {
  return Math.min(REVEAL_MAX_MS, Math.max(0, rows) * ROW_MS);
}

export function revealFrame(
  lines: readonly string[],
  start: number,
  end: number,
  elapsed: number,
  blank: string,
): string[] {
  const rows = end - start;
  const duration = revealDuration(rows);
  if (elapsed >= duration) return [...lines];
  const edge = Math.floor((elapsed / duration) * (rows + SOFT_ROWS));
  return lines.map((line, index) => {
    if (index < start || index >= end) return line;
    const row = index - start;
    if (row >= edge) return blank;
    return row >= edge - SOFT_ROWS ? type.muted(stripAnsi(line)) : line;
  });
}
