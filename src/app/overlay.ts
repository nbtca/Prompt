import { canLayer, raised, space, sunk } from '../core/theme.js';
import { clipAnsiToVisualWidth, padEndV, visualWidth } from '../core/text.js';

const MAX_PANEL_COLS = 72;
const MIN_PANEL_COLS = 40;
const SIDE = 2;

/**
 * Floats a panel over the page it was opened from: the page stays in place but sinks toward the
 * background, and the panel sits on a raised surface a quarter of the way down. Without truecolor, or when
 * the panel would not fit, the panel replaces the page as before. Pass the page without its ambient
 * picture: sinking strips the colours its blocks are drawn with and leaves grey slabs.
 */
export function layered(
  page: readonly string[],
  panel: readonly string[],
  cols: number,
  rows: number,
): string[] {
  const width = Math.min(MAX_PANEL_COLS, cols - SIDE * 2 - visualWidth(space.indent));
  if (!canLayer() || width < MIN_PANEL_COLS || !Number.isFinite(rows)) return [...panel];
  const content = panel.map((line) => line.replace(/^ {3}/, ''));
  const height = content.length + 2;
  if (height > rows) return [...panel];
  const top = Math.max(0, Math.min(Math.floor((rows - height) / 4), rows - height));
  const left = visualWidth(space.indent) + SIDE;
  const pad = ' '.repeat(SIDE);
  const box = ['', ...content, ''].map((line) =>
    raised(pad + padEndV(clipAnsiToVisualWidth(line, width - SIDE * 2), width - SIDE * 2) + pad),
  );
  return Array.from({ length: Math.max(rows, page.length) }, (_, row) => {
    const under = sunk(page[row] ?? '');
    const inside = row - top;
    const panelLine = box[inside];
    if (panelLine === undefined) return under;
    return ' '.repeat(left) + panelLine;
  }).slice(0, rows);
}
