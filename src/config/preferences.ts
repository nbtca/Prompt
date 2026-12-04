import fs from 'fs';
import path from 'path';
import chalk from 'chalk';
import { getConfigDir, getConfigDirCandidates, getWritableConfigDir } from './paths.js';

export type IconMode = 'auto' | 'ascii' | 'unicode';
export type ColorMode = 'auto' | 'on' | 'off';
export type PictureDetail = 'ascii' | 'fine';
/** Which pages draw pictures in their free space: every page, only Home, or none. */
export type Decoration = 'all' | 'home' | 'off';

export interface Preferences {
  iconMode: IconMode;
  colorMode: ColorMode;
  pictureDetail: PictureDetail;
  decoration: Decoration;
}

const DEFAULT_PREFERENCES: Preferences = {
  iconMode: 'auto',
  colorMode: 'auto',
  pictureDetail: 'ascii',
  decoration: 'all',
};
const detectedColorLevel = chalk.level;
const inheritedNoColor = process.env['NO_COLOR'];
const inheritedForceColor = process.env['FORCE_COLOR'];

function getPreferencesPath(): string {
  return path.join(getConfigDir(), 'preferences.json');
}

function getWritablePreferencesPath(): string {
  return path.join(getWritableConfigDir(), 'preferences.json');
}

export function loadPreferences(): Preferences {
  try {
    const prefPath = getPreferencesPath();
    const raw = JSON.parse(fs.readFileSync(prefPath, 'utf-8')) as Partial<Preferences>;
    const iconMode: IconMode =
      raw.iconMode === 'ascii' || raw.iconMode === 'unicode' || raw.iconMode === 'auto'
        ? raw.iconMode
        : DEFAULT_PREFERENCES.iconMode;
    const colorMode: ColorMode =
      raw.colorMode === 'on' || raw.colorMode === 'off' || raw.colorMode === 'auto'
        ? raw.colorMode
        : DEFAULT_PREFERENCES.colorMode;
    const pictureDetail: PictureDetail =
      raw.pictureDetail === 'fine' ? 'fine' : DEFAULT_PREFERENCES.pictureDetail;
    const decoration: Decoration =
      raw.decoration === 'home' || raw.decoration === 'off' || raw.decoration === 'all'
        ? raw.decoration
        : DEFAULT_PREFERENCES.decoration;
    return { iconMode, colorMode, pictureDetail, decoration };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

let cachedDecoration: Decoration | undefined;

/** The decoration preference, read once per change rather than on every frame. */
export function resolveDecoration(): Decoration {
  cachedDecoration ??= loadPreferences().decoration;
  return cachedDecoration;
}

function savePreferences(preferences: Preferences): boolean {
  cachedDecoration = preferences.decoration;
  try {
    fs.writeFileSync(getWritablePreferencesPath(), JSON.stringify(preferences, null, 2));
    return true;
  } catch {
    return false;
  }
}

export function setIconMode(mode: IconMode): boolean {
  const prefs = loadPreferences();
  prefs.iconMode = mode;
  return savePreferences(prefs);
}

export function setColorMode(mode: ColorMode): boolean {
  const prefs = loadPreferences();
  prefs.colorMode = mode;
  return savePreferences(prefs);
}

export function setPictureDetail(detail: PictureDetail): boolean {
  const prefs = loadPreferences();
  prefs.pictureDetail = detail;
  return savePreferences(prefs);
}

export function setDecoration(decoration: Decoration): boolean {
  const prefs = loadPreferences();
  prefs.decoration = decoration;
  return savePreferences(prefs);
}

export function resetPreferences(): boolean {
  return savePreferences({ ...DEFAULT_PREFERENCES });
}

/** A first launch: neither preferences nor a language choice has ever been saved. */
export function needsOnboarding(): boolean {
  return getConfigDirCandidates().every(
    (dir) =>
      !fs.existsSync(path.join(dir, 'preferences.json')) &&
      !fs.existsSync(path.join(dir, 'language.json')),
  );
}

/** Saves the current preferences so later launches skip the welcome. */
export function markOnboarded(): boolean {
  return savePreferences(loadPreferences());
}

export function resolveIconMode(): IconMode {
  const env = (process.env['NBTCA_ICON_MODE'] ?? '').toLowerCase();
  if (env === 'ascii' || env === 'unicode' || env === 'auto') {
    return env;
  }
  return loadPreferences().iconMode;
}

export function resolveColorMode(): ColorMode {
  const env = (process.env['NBTCA_COLOR_MODE'] ?? '').toLowerCase();
  if (env === 'on' || env === 'off' || env === 'auto') {
    return env;
  }
  return loadPreferences().colorMode;
}

export function applyColorModePreference(forcePlain: boolean): void {
  const mode = forcePlain ? 'off' : resolveColorMode();
  if (mode === 'off') {
    delete process.env['FORCE_COLOR'];
    process.env['NO_COLOR'] = '1';
    chalk.level = 0;
    return;
  }

  if (mode === 'on') {
    delete process.env['NO_COLOR'];
    delete process.env['FORCE_COLOR'];
    chalk.level = 3;
    return;
  }

  if (inheritedNoColor === undefined) delete process.env['NO_COLOR'];
  else process.env['NO_COLOR'] = inheritedNoColor;
  if (inheritedForceColor === undefined) delete process.env['FORCE_COLOR'];
  else process.env['FORCE_COLOR'] = inheritedForceColor;
  chalk.level = inheritedNoColor ? 0 : detectedColorLevel;
}
