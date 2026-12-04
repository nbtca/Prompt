import { emblemLines } from '../core/logo.js';
import { padEndV, stripAnsi, visualWidth } from '../core/text.js';
import chalk from 'chalk';
import { pictureMode, renderBitmap, type Bitmap } from '../core/pixel-art.js';
import { mountainScene, scaleBitmap, shelfScene, skyScene } from '../art/scene.js';
import { starMapScene, type EventStar } from '../art/star-map.js';
import { teaCup } from '../art/motifs.js';
import { gasGiantLines, moonLines, planetSize } from '../art/planet.js';
import { space, type } from '../core/theme.js';
import type { Decoration } from '../config/preferences.js';
import type { ViewId } from './keys.js';

/** What a page draws in the space its content leaves empty. */
export type AmbientSpec =
  | { kind: 'sky'; rest?: boolean }
  | { kind: 'shelf' }
  | { kind: 'mountain'; progress: number; weeks: number }
  | { kind: 'emblem' }
  | { kind: 'planet'; style: 'moon' | 'gas' }
  | { kind: 'icon'; icon: Bitmap }
  | { kind: 'stars'; stars: readonly EventStar[]; icon: Bitmap; legend: string };

const GAP = 4;
const MIN_COLS = 30;
const MIN_ROWS = 7;
const MIN_PANORAMA_ROWS = 8;
const MAX_COLS = 130;
const TEA_COLS = 16;
const TEA_ROWS = 6;
const SCENE_GAMMA = 0.8;
const FINE = { x: 2, y: 4 } as const;

const cache = new Map<string, string[]>();

function remember(key: string, build: () => string[]): string[] {
  const hit = cache.get(key);
  if (hit) return hit;
  const lines = build();
  if (cache.size >= 8) cache.delete(cache.keys().next().value ?? '');
  cache.set(key, lines);
  return lines;
}

/** A landscape that fills the given box of cells with Braille-fine pixels, or undefined when the box is too small. */
function scene(spec: AmbientSpec, cols: number, rows: number, now: Date): string[] | undefined {
  if (spec.kind === 'emblem' || spec.kind === 'planet' || spec.kind === 'icon') return undefined;
  const width = Math.min(cols, MAX_COLS);
  if (width < MIN_COLS || rows < MIN_ROWS) return undefined;
  const minute = Math.floor(now.getTime() / 300_000);
  const key = [
    spec.kind,
    width,
    rows,
    minute,
    spec.kind === 'mountain' ? spec.progress.toFixed(3) : '',
    spec.kind === 'stars' ? `${spec.stars.length}:${spec.stars.at(-1)?.at ?? 0}` : '',
    pictureMode(),
    chalk.level,
  ].join('|');
  return remember(key, () => {
    const pixels = { width: width * FINE.x, height: rows * FINE.y };
    const bitmap =
      spec.kind === 'sky'
        ? skyScene(pixels.width, pixels.height, now)
        : spec.kind === 'mountain'
          ? mountainScene(pixels.width, pixels.height, spec.progress, spec.weeks, now)
          : spec.kind === 'stars'
            ? starMapScene(pixels.width, pixels.height, spec.stars, now)
            : shelfScene(pixels.width, pixels.height);
    return renderBitmap(bitmap, undefined, SCENE_GAMMA);
  });
}

function compact(spec: AmbientSpec, cols: number, rows: number, now: Date): string[] | undefined {
  if (spec.kind === 'emblem') return emblemLines(cols, rows);
  if (spec.kind === 'sky') {
    if (spec.rest) return cols < TEA_COLS || rows < TEA_ROWS ? undefined : teaCup(now.getTime());
    return cols < MIN_COLS ? undefined : moonLines(planetSize(cols, rows), now);
  }
  if (spec.kind === 'planet') {
    const size = planetSize(cols, rows);
    return spec.style === 'moon' ? moonLines(size, now) : gasGiantLines(size);
  }
  if (spec.kind !== 'icon' && spec.kind !== 'stars') return undefined;
  const factor = Math.min(
    Math.floor(cols / (spec.icon.rows[0]?.length ?? 1)),
    Math.floor((rows * 2) / spec.icon.rows.length),
    3,
  );
  return factor >= 2 ? renderBitmap(scaleBitmap(spec.icon, factor)) : undefined;
}

/** Pages whose pictures are only decoration around a menu, drawn quietly so the menu stays first. */
const QUIET_VIEWS: ReadonlySet<ViewId> = new Set(['docs', 'settings']);

export interface AmbientPlan {
  spec: AmbientSpec;
  muted: boolean;
}

/** Applies the decoration preference to the picture a page asks for. */
export function planAmbient(
  view: ViewId,
  spec: AmbientSpec | undefined,
  decoration: Decoration,
): AmbientPlan | undefined {
  if (!spec || decoration === 'off') return undefined;
  if (decoration === 'home' && view !== 'home') return undefined;
  return { spec, muted: QUIET_VIEWS.has(view) };
}

function quiet(lines: string[]): string[] {
  return lines.map((line) => type.muted(stripAnsi(line)));
}

/**
 * Fills the empty space of a page: a full-width panorama underneath when enough rows are free,
 * otherwise a picture to the right of the content, as large as the leftover space allows.
 */
export function withAmbient(
  body: readonly string[],
  spec: AmbientSpec | undefined,
  cols: number,
  bodyRows: number,
  now = new Date(),
  muted = false,
): string[] {
  if (!spec || !Number.isFinite(cols) || !Number.isFinite(bodyRows)) return [...body];
  const tone = (lines: string[]): string[] => (muted ? quiet(lines) : lines);
  const indent = visualWidth(space.indent);
  const rows = Math.floor(bodyRows);

  const legend = spec.kind === 'stars' ? [space.indent + spec.legend] : [];
  const below = rows - body.length - 1 - legend.length;
  const panorama = scene(spec, cols - indent * 2, below, now);
  if (panorama && below >= MIN_PANORAMA_ROWS) {
    return [...body, '', ...tone(panorama).map((line) => space.indent + line), ...legend];
  }

  const contentWidth = Math.max(0, ...body.map(visualWidth));
  const width = cols - contentWidth - GAP - indent;
  const side = Math.min(rows - 1, Math.round(Math.min(width, MAX_COLS) * 0.55));
  const picture =
    (spec.kind === 'stars' ? undefined : scene(spec, width, side, now)) ??
    compact(spec, width, rows - 1, now);
  if (!picture) return [...body];
  const art = tone(picture);

  return Array.from({ length: Math.max(body.length, art.length) }, (_, index) => {
    const left = body[index] ?? '';
    const right = art[index];
    return right === undefined ? left : `${padEndV(left, contentWidth + GAP)}${right}`;
  });
}
