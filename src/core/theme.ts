import chalk from 'chalk';
import { pickIcon } from './icons.js';
import { blend, isLight, readable, terminalColors, type Rgb } from './palette.js';

const BRAND_STOPS = [
  { at: 0, rgb: [0x12, 0x46, 0x89] },
  { at: 0.55, rgb: [0x0e, 0xa5, 0xe9] },
  { at: 1, rgb: [0x06, 0xb6, 0xd4] },
] as const;

function brandColorAt(position: number): [number, number, number] {
  const upper = BRAND_STOPS.findIndex((stop) => stop.at >= position);
  const to = BRAND_STOPS[Math.max(upper, 1)] ?? BRAND_STOPS[2];
  const from = BRAND_STOPS[Math.max(upper, 1) - 1] ?? BRAND_STOPS[0];
  const ratio = (position - from.at) / (to.at - from.at);
  const mix = (index: 0 | 1 | 2) =>
    Math.round(from.rgb[index] + (to.rgb[index] - from.rgb[index]) * ratio);
  return [mix(0), mix(1), mix(2)];
}

export function brandGradient(text: string): string {
  const lines = text.split('\n').map((line) => Array.from(line));
  const span = Math.max(1, ...lines.map((line) => line.length - 1));
  return lines
    .map((line) =>
      line
        .map((char, column) =>
          char.trim() ? chalk.rgb(...brandColorAt(Math.min(1, column / span)))(char) : char,
        )
        .join(''),
    )
    .join('\n');
}

export function brandMark(s: string): string {
  if (process.env['NO_COLOR']) return s;
  return chalk.bold(brandGradient(s));
}

type Tone = 'hint' | 'muted' | 'rule';

// Share of the foreground mixed over the background, and the contrast each tone must keep.
const TONES: Record<Tone, { alpha: number; ratio: number }> = {
  hint: { alpha: 0.72, ratio: 4.5 },
  muted: { alpha: 0.5, ratio: 3 },
  rule: { alpha: 0.28, ratio: 1.6 },
};

let toneCache: { key: string; tones: Record<Tone, Rgb> } | undefined;

function derived(tone: Tone, s: string): string | undefined {
  const colors = terminalColors();
  if (!colors || chalk.level < 3) return undefined;
  const key = `${colors.fg.join()}|${colors.bg.join()}`;
  if (toneCache?.key !== key) {
    const make = (name: Tone) =>
      readable(blend(colors.fg, colors.bg, TONES[name].alpha), colors.bg, TONES[name].ratio);
    toneCache = { key, tones: { hint: make('hint'), muted: make('muted'), rule: make('rule') } };
  }
  return chalk.rgb(...toneCache.tones[tone])(s);
}

const BRAND: Rgb = [14, 165, 233];

function surface(): { fg: Rgb; bg: Rgb } | undefined {
  const colors = terminalColors();
  return colors && chalk.level >= 3 && !process.env['NO_COLOR'] ? colors : undefined;
}

/** Paints a background behind styled text, reopening it after every reset inside so no span punches a hole. */
function onBackground(s: string, color: Rgb): string {
  const open = `\x1b[48;2;${color.join(';')}m`;
  return open + s.replace(/\x1b\[(?:0|49)?m/g, (reset) => reset + open) + '\x1b[49m';
}

/** A background wash for the selected row: the brand colour mixed lightly into the terminal background. */
export function selectionWash(s: string): string {
  const colors = surface();
  if (!colors) return s;
  return onBackground(s, blend(BRAND, colors.bg, isLight(colors.bg) ? 0.1 : 0.16));
}

/** True when the terminal can show a panel floating over a dimmed page. */
export function canLayer(): boolean {
  return surface() !== undefined;
}

/** A page line pushed back behind an overlay: its text kept, its colour sunk toward the background. */
export function sunk(line: string): string {
  const colors = surface();
  if (!colors) return line;
  return chalk.rgb(...blend(colors.fg, colors.bg, 0.22))(line.replace(/\x1b\[[0-9;]*m/g, ''));
}

/** A raised surface for overlays: slightly lighter than the page on dark terminals, darker on light ones. */
export function raised(s: string): string {
  const colors = surface();
  if (!colors) return s;
  const toward: Rgb = isLight(colors.bg) ? [0, 0, 0] : [255, 255, 255];
  return onBackground(s, blend(toward, colors.bg, isLight(colors.bg) ? 0.045 : 0.07));
}

/** True when the terminal reported a light background. */
export function lightBackground(): boolean {
  const colors = terminalColors();
  return colors !== undefined && isLight(colors.bg);
}

export const c = {
  brand: (s: string) => chalk.hex('#0ea5e9')(s),
  accent: (s: string) => chalk.cyan(s),

  success: (s: string) => chalk.green(s),
  error: (s: string) => chalk.red(s),
  warn: (s: string) => chalk.yellow(s),

  heading: (s: string) => chalk.bold(s),
  muted: (s: string) => derived('muted', s) ?? chalk.dim(s),
  rule: (s: string) => derived('rule', s) ?? chalk.dim(s),
  subtle: (s: string) => chalk.gray(s),

  label: (s: string) => chalk.bold.cyan(s),
  url: (s: string) => chalk.dim.underline(s),
  // ANSI yellow drops below 2:1 contrast on light palettes, and cyan is taken by links.
  code: (s: string) => chalk.magenta(s),
  version: (s: string) => chalk.dim(s),

  latency: (ms: number): string => {
    const s = `${ms}ms`;
    if (ms < 200) return chalk.green(s);
    if (ms < 1000) return chalk.yellow(s);
    return chalk.red(s);
  },
};

export const glyph = {
  cursor: () => pickIcon('→', '>'),
  rule: () => pickIcon('─', '-'),
  bar: () => pickIcon('│', '|'),
  bullet: () => pickIcon('·', '.'),
  sep: () => pickIcon('·', '-'),
  dot: () => pickIcon('●', '*'),
  updown: () => pickIcon('↑↓', 'up/down'),
  enter: () => pickIcon('⏎', 'enter'),
  barFilled: () => pickIcon('█', '#'),
  barEmpty: () => pickIcon('░', '-'),
};

export const MAX_FRAME_COLS = 120;

export const space = {
  indent: '   ',
} as const;

export function frameWidth(cols: number): number {
  return Math.min(cols, MAX_FRAME_COLS);
}

export function frameLeft(cols: number): number {
  return Math.floor((cols - frameWidth(cols)) / 2);
}

const RIGHT_MARGIN_MIN_COLS = 40;

export function bodyEdge(cols: number): number {
  return cols >= RIGHT_MARGIN_MIN_COLS ? cols - space.indent.length : cols;
}

export function bodyWidth(cols: number): number {
  return Number.isFinite(cols) ? bodyEdge(Math.max(1, Math.floor(cols))) : Number.POSITIVE_INFINITY;
}

export const type = {
  heading: (s: string) => chalk.bold(s),
  label: (s: string) => s,
  body: (s: string) => s,
  hint: (s: string) => derived('hint', s) ?? s,
  // A fixed mid-gray rather than SGR dim: some palettes render dim text close to invisible.
  muted: (s: string) =>
    derived('muted', s) ?? (chalk.level >= 2 ? chalk.hex('#7c8594')(s) : chalk.gray(s)),
  active: (s: string) => chalk.bold(c.brand(s)),
  cursor: (s: string) => chalk.bgHex('#0ea5e9').black(s),
};
