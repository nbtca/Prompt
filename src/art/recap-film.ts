import type { Bitmap } from '../core/pixel-art.js';
import { Canvas, mix, random } from './scene.js';
import { NUMERAL_FONT } from './numerals.js';

const FINE = { x: 2, y: 4 } as const;
const GLYPH_W = 3;
const GLYPH_H = 5;
const MAX_SCALE = 4;
const GATHER_MS = 1100;
const SWEEP_MS = 900;
const TRAIL = 0.06;
const COLD = '#124689';
const WARM = '#06b6d4';
const GLOW = '#e0f7ff';
const DUST = '#2a3550';

/** How long one card's film runs before it holds still. */
export const FILM_MS = GATHER_MS + SWEEP_MS;

interface Particle {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  delay: number;
}

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

function targets(text: string, scale: number, width: number, height: number): [number, number][] {
  const glyphs = Array.from(text, (ch) => NUMERAL_FONT[ch]).filter((rows) => rows !== undefined);
  const span = glyphs.length * (GLYPH_W + 1) - 1;
  const left = Math.floor((width - span * scale) / 2);
  const top = Math.floor((height - GLYPH_H * scale) / 2);
  const points: [number, number][] = [];
  glyphs.forEach((rows, index) => {
    for (let gy = 0; gy < GLYPH_H; gy++) {
      for (let gx = 0; gx < GLYPH_W; gx++) {
        if (rows[gy]?.charAt(gx) !== '#') continue;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            points.push([left + (index * (GLYPH_W + 1) + gx) * scale + dx, top + gy * scale + dy]);
          }
        }
      }
    }
  });
  return points;
}

/** The largest whole scale at which `text` fits the cell box, or 0 when even scale 1 does not. */
export function filmScale(text: string, cols: number, rows: number): number {
  const span = Array.from(text).length * (GLYPH_W + 1) - 1;
  return Math.min(
    MAX_SCALE,
    Math.floor((cols * FINE.x) / span),
    Math.floor((rows * FINE.y) / GLYPH_H),
  );
}

/**
 * One frame of a number assembling itself: dust drifts in from the edges, settles into pixel digits,
 * and a band of light sweeps across them. Past FILM_MS the frame no longer changes.
 */
export function recapFilm(text: string, cols: number, rows: number, elapsedMs: number): Bitmap {
  const width = cols * FINE.x;
  const height = rows * FINE.y;
  const c = new Canvas(width, height);
  const scale = filmScale(text, cols, rows);
  const rand = random(text.length * 7919 + 17);
  const dust = 1 - Math.min(1, Math.max(0, (elapsedMs - GATHER_MS) / SWEEP_MS));
  for (let index = 0; index < Math.round((width * height) / 90); index++) {
    const x = rand() * width;
    const y = rand() * height;
    const twinkle = 0.5 + 0.5 * Math.sin(elapsedMs / 300 + index);
    if (rand() < 0.6 && dust > 0) c.set(x, y, mix('#000000', DUST, twinkle * dust));
  }
  if (scale < 1) return c.toBitmap();

  const particles: Particle[] = targets(text, scale, width, height).map(([toX, toY]) => {
    const angle = rand() * Math.PI * 2;
    const reach = Math.hypot(width, height) * (0.35 + rand() * 0.3);
    return {
      fromX: width / 2 + Math.cos(angle) * reach,
      fromY: height / 2 + Math.sin(angle) * reach * 0.5,
      toX,
      toY,
      delay: rand() * 0.35,
    };
  });

  const gather = Math.min(1, elapsedMs / GATHER_MS);
  const sweep = (elapsedMs - GATHER_MS) / SWEEP_MS;
  const front = -0.2 * width + sweep * 1.4 * width;
  const at = (p: Particle, t: number): [number, number] => {
    const local = easeInOut(Math.min(1, Math.max(0, (t - p.delay) / (1 - p.delay))));
    return [p.fromX + (p.toX - p.fromX) * local, p.fromY + (p.toY - p.fromY) * local];
  };
  for (const p of particles) {
    const hue = mix(COLD, WARM, p.toX / width);
    if (gather < 1) {
      const [tx, ty] = at(p, Math.max(0, gather - TRAIL));
      c.set(tx, ty, mix('#000000', hue, 0.45));
    }
    const [x, y] = at(p, gather);
    const lit =
      sweep > 0 && sweep < 1 ? Math.max(0, 1 - Math.abs(p.toX - front) / (width * 0.12)) : 0;
    c.set(x, y, mix(hue, GLOW, lit));
  }
  return c.toBitmap();
}
