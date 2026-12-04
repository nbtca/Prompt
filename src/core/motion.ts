import { getCapabilities } from './capabilities.js';
import { ansi } from './canvas.js';
import chalk from 'chalk';
import { c, type } from './theme.js';

const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
    function done(): void {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
  });
}

let animateUntil = 0;

export function animateFor(durationMs: number, now = Date.now()): void {
  if (getCapabilities().motion === 'none') return;
  animateUntil = Math.max(animateUntil, now + durationMs);
}

let settledAt = 0;

/** True until one frame has been drawn after every requested animation ended. */
export function needsFrame(now = Date.now()): boolean {
  if (now < animateUntil) return true;
  if (settledAt >= animateUntil) return false;
  settledAt = animateUntil;
  return true;
}

export function easeOut(
  startedAt: number | undefined,
  durationMs: number,
  now = Date.now(),
  reduced = getCapabilities().reducedMotion,
): number {
  if (startedAt === undefined || reduced) return 1;
  const t = Math.min(1, Math.max(0, (now - startedAt) / durationMs));
  return 1 - (1 - t) ** 3;
}

const CONFIRM_HOLD_MS = 1200;
const CONFIRM_FADE_MS = 240;

export function confirmation(
  text: string,
  shownAt: number | undefined,
  now = Date.now(),
  motion = getCapabilities().motion,
): string {
  const settled = (): string => type.muted(text);
  if (shownAt === undefined) return settled();
  if (motion === 'none') return c.success(text);
  const elapsed = now - shownAt;
  if (elapsed >= CONFIRM_HOLD_MS + CONFIRM_FADE_MS) return settled();
  if (chalk.level < 3) return elapsed < CONFIRM_HOLD_MS ? c.success(text) : settled();
  const t = Math.max(0, elapsed - CONFIRM_HOLD_MS) / CONFIRM_FADE_MS;
  const mix = (from: number, to: number): number => Math.round(from + (to - from) * t);
  return chalk.rgb(mix(34, 124), mix(197, 133), mix(94, 148))(text);
}

export function startConfirmation(now = Date.now()): number {
  animateFor(CONFIRM_HOLD_MS + CONFIRM_FADE_MS, now);
  return now;
}

export interface RevealOptions {
  reducedMotion?: boolean;
  stepMs?: number;
  write?: (s: string) => void;
  signal?: AbortSignal;
}

export async function typeReveal(lines: string[], opts: RevealOptions = {}): Promise<void> {
  const write =
    opts.write ??
    ((s: string) => {
      process.stdout.write(s);
    });
  const reduced = opts.reducedMotion ?? getCapabilities().reducedMotion;

  if (reduced) {
    write(lines.join('\n') + '\n');
    return;
  }

  const stepMs = opts.stepMs ?? 45;
  for (const [index, line] of lines.entries()) {
    if (opts.signal?.aborted) {
      write(lines.slice(index).join('\n') + '\n');
      return;
    }
    write(line + '\n');
    await sleep(stepMs, opts.signal);
  }
}

const BRAILLE_BASE = 0x2800;

function brailleMask(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  return code >= BRAILLE_BASE && code <= BRAILLE_BASE + 0xff ? code - BRAILLE_BASE : -1;
}

export interface MaterializeOptions {
  /** Painter for the in-between frames; the gradient is wasted on a scatter of dots. */
  paintProgress?: (s: string) => string;
  reducedMotion?: boolean;
  frames?: number;
  frameMs?: number;
  write?: (s: string) => void;
  random?: () => number;
  signal?: AbortSignal;
}

export async function materializeBraille(
  art: string,
  paint: (s: string) => string,
  opts: MaterializeOptions = {},
): Promise<void> {
  const write =
    opts.write ??
    ((s: string) => {
      process.stdout.write(s);
    });
  const reduced = opts.reducedMotion ?? getCapabilities().reducedMotion;
  const lines = art.split('\n');
  const charGrid = lines.map((line) =>
    Array.from(GRAPHEME_SEGMENTER.segment(line), ({ segment }) => segment),
  );
  const maskGrid = charGrid.map((row) => row.map(brailleMask));

  if (reduced || !maskGrid.some((row) => row.some((m) => m > 0))) {
    write(paint(art) + '\n');
    return;
  }

  const dots: [row: number, col: number, bit: number][] = [];
  maskGrid.forEach((row, r) => {
    row.forEach((mask, c) => {
      if (mask <= 0) return;
      for (let bit = 0; bit < 8; bit++) if (mask & (1 << bit)) dots.push([r, c, bit]);
    });
  });

  const rand = opts.random ?? Math.random;
  for (let i = dots.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const a = dots[i],
      b = dots[j];
    if (a && b) {
      dots[i] = b;
      dots[j] = a;
    }
  }

  const acc = maskGrid.map((row) => row.map(() => 0));
  const renderFrame = (): string =>
    charGrid
      .map((row, r) =>
        row
          .map((original, c) => {
            const mask = maskGrid[r]?.[c] ?? -1;
            if (mask <= 0) return original;
            return String.fromCodePoint(BRAILLE_BASE + (acc[r]?.[c] ?? 0));
          })
          .join(''),
      )
      .join('\n');

  const frameCount = Math.max(1, opts.frames ?? 12);
  const frameMs = opts.frameMs ?? 35;
  let shown = 0;
  for (let f = 1; f <= frameCount; f++) {
    if (opts.signal?.aborted) f = frameCount;
    const target = Math.round((dots.length * f) / frameCount);
    while (shown < target) {
      const d = dots[shown];
      if (d) {
        const [r, c, bit] = d;
        const row = acc[r];
        if (row) row[c] = (row[c] ?? 0) | (1 << bit);
      }
      shown++;
    }
    const painter = f === frameCount ? paint : (opts.paintProgress ?? paint);
    write(painter(renderFrame()) + '\n');
    if (f < frameCount) {
      await sleep(frameMs, opts.signal);
      write(ansi.cursorUp(lines.length) + ansi.cursorToCol0 + ansi.eraseDown);
    }
  }
}
