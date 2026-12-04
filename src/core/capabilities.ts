import { useUnicodeIcons } from './icons.js';
import { resolveColorMode } from '../config/preferences.js';

export interface Capabilities {
  isTTY: boolean;
  unicode: boolean;
  color: boolean;
  reducedMotion: boolean;
  motion: MotionLevel;
}

export type MotionLevel = 'none' | 'basic' | 'full';

function isTty(value: unknown): boolean {
  return value === true;
}

export function deriveMotion(o: {
  isTTY: boolean;
  color: boolean;
  env?: NodeJS.ProcessEnv;
}): MotionLevel {
  const env = o.env ?? process.env;
  if (!o.isTTY || env['CI'] || (env['TERM'] ?? '').toLowerCase() === 'dumb') return 'none';
  if (env['NBTCA_NO_MOTION']) return 'none';
  const asked = (env['NBTCA_MOTION'] ?? '').toLowerCase();
  if (asked === 'none' || asked === 'basic' || asked === 'full') return asked;
  return o.color ? 'full' : 'none';
}

function detectColor(): boolean {
  if (process.env['NO_COLOR']) return false;
  const mode = resolveColorMode();
  if (mode === 'off') return false;
  if (mode === 'on') return true;
  return isTty(process.stdout.isTTY);
}

let cached: Capabilities | null = null;

export function getCapabilities(): Capabilities {
  if (cached) return cached;
  const isTTY = isTty(process.stdout.isTTY) && isTty(process.stdin.isTTY);
  const unicode = useUnicodeIcons();
  const color = detectColor();
  const motion = deriveMotion({ isTTY, color });
  cached = { isTTY, unicode, color, reducedMotion: motion !== 'full', motion };
  return cached;
}

export function resetCapabilities(): void {
  cached = null;
}
