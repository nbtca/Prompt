import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { APP_INFO } from '../config/data.js';
import { getStateDir, getWritableStateDir } from '../config/paths.js';
import { sanitizeTerminalLine } from '../core/text.js';
import { fetchLatestVersion, isNewer } from './update.js';

export const UPDATE_STATE_FILE = 'update-check.json';
const CHECK_INTERVAL_MS = 24 * 3_600_000;
const RELEASES_URL = 'https://api.github.com/repos/nbtca/Prompt/releases?per_page=30';
const RELEASES_TIMEOUT_MS = 8000;
const VERSION_RE = /^\d+\.\d+\.\d+$/;

export type ChangeKind = 'feat' | 'fix' | 'perf';

export interface Release {
  version: string;
  publishedAt?: string;
  changes: { kind: ChangeKind; text: string }[];
}

export type UpdateNotice =
  | { kind: 'available'; current: string; latest: string; appearedAt: number }
  | { kind: 'updated'; from: string; current: string }
  | { kind: 'installed'; current: string; latest: string }
  | { kind: 'current'; current: string };

interface UpdateState {
  checkedAt?: number;
  latest?: string;
  skipped?: string;
  lastRun?: string;
}

function readState(dir: string): UpdateState {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, UPDATE_STATE_FILE), 'utf8')) as unknown;
    if (typeof raw !== 'object' || raw === null) return {};
    const value = raw as Record<string, unknown>;
    const version = (key: string) =>
      typeof value[key] === 'string' && VERSION_RE.test(value[key]) ? { [key]: value[key] } : {};
    return {
      ...(typeof value['checkedAt'] === 'number' ? { checkedAt: value['checkedAt'] } : {}),
      ...version('latest'),
      ...version('skipped'),
      ...version('lastRun'),
    };
  } catch {
    return {};
  }
}

function writeState(dir: string, state: UpdateState): void {
  try {
    fs.writeFileSync(path.join(dir, UPDATE_STATE_FILE), JSON.stringify(state), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // An unwritable state directory only means the check runs again next launch.
  }
}

export function updateChecksDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return [env['NBTCA_NO_UPDATE_CHECK'], env['CI']].some(Boolean);
}

let notice: UpdateNotice | undefined;
let releases: Release[] | undefined;
let releasesPending: Promise<Release[] | undefined> | undefined;

export function peekUpdateNotice(): UpdateNotice | undefined {
  return notice;
}

function resolveNotice(state: UpdateState, current: string, now: number): UpdateNotice {
  if (state.latest && isNewer(current, state.latest) && state.latest !== state.skipped) {
    return { kind: 'available', current, latest: state.latest, appearedAt: now };
  }
  if (state.lastRun && isNewer(state.lastRun, current)) {
    return { kind: 'updated', from: state.lastRun, current };
  }
  return { kind: 'current', current };
}

export interface UpdateCheckOptions {
  dir?: string;
  current?: string;
  fetcher?: typeof fetch;
  now?: () => number;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}

/**
 * Sets the notice from the cached check at once, then asks npm when the last answer is a day old.
 * Calls `changed` whenever the notice changes.
 */
export async function startUpdateCheck(
  changed: () => void,
  options: UpdateCheckOptions = {},
): Promise<void> {
  const current = options.current ?? APP_INFO.version;
  const now = options.now ?? Date.now;
  let dir: string;
  try {
    dir = options.dir ?? getWritableStateDir();
  } catch {
    dir = getStateDir();
  }
  const state = readState(dir);
  notice = resolveNotice(state, current, now());
  // The "updated" line belongs to the first launch of a version only.
  writeState(dir, { ...state, lastRun: current });
  changed();
  if (updateChecksDisabled(options.env)) return;
  if (state.checkedAt !== undefined && now() - state.checkedAt < CHECK_INTERVAL_MS) return;
  const latest = await fetchLatestVersion(options.fetcher);
  if (options.signal?.aborted || 'error' in latest || !VERSION_RE.test(latest.version)) return;
  const next = { ...readState(dir), checkedAt: now(), latest: latest.version, lastRun: current };
  writeState(dir, next);
  const resolved = resolveNotice({ ...next, lastRun: state.lastRun ?? current }, current, now());
  if (resolved.kind !== 'available' || notice.kind === 'installed') return;
  if (notice.kind === 'available' && notice.latest === resolved.latest) return;
  notice = resolved;
  changed();
}

/** The running process stays on the old code, so the header says to restart rather than offering the update again. */
export function markInstalled(version: string): void {
  if (notice?.kind === 'available' && notice.latest === version) {
    notice = { kind: 'installed', current: notice.current, latest: version };
  }
}

export function skipVersion(version: string, dir?: string): void {
  let target: string;
  try {
    target = dir ?? getWritableStateDir();
  } catch {
    return;
  }
  writeState(target, { ...readState(target), skipped: version });
  if (notice?.kind === 'available' && notice.latest === version) {
    notice = { kind: 'current', current: notice.current };
  }
}

const CHANGE_RE = /^\*\s+(feat|fix|perf)(?:\([^)]*\))?!?:\s*(.+?)(?:\s+by\s+@\S+\s+in\s+\S+)?\s*$/u;

/** The user-facing lines of a generated GitHub release body; docs, chores and release PRs are left out. */
export function parseReleaseBody(body: string): Release['changes'] {
  return body.split(/\r?\n/).flatMap((line) => {
    const match = CHANGE_RE.exec(line.trim());
    const kind = match?.[1] as ChangeKind | undefined;
    const text = match?.[2] ? sanitizeTerminalLine(match[2]) : '';
    return kind && text ? [{ kind, text }] : [];
  });
}

export function parseReleases(payload: unknown): Release[] {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return [];
    const value = item as Record<string, unknown>;
    if (value['draft'] === true || value['prerelease'] === true) return [];
    const tag = typeof value['tag_name'] === 'string' ? value['tag_name'].replace(/^v/, '') : '';
    if (!VERSION_RE.test(tag)) return [];
    const publishedAt =
      typeof value['published_at'] === 'string' ? { publishedAt: value['published_at'] } : {};
    const body = typeof value['body'] === 'string' ? value['body'] : '';
    return [{ version: tag, ...publishedAt, changes: parseReleaseBody(body) }];
  });
}

/** The releases a notice is about, newest first: the gap to the latest, the versions just installed, or this one. */
export function releasesFor(target: UpdateNotice, all: readonly Release[]): Release[] {
  const within = (low: string, high: string) =>
    all.filter((release) => isNewer(low, release.version) && !isNewer(high, release.version));
  if (target.kind === 'available' || target.kind === 'installed') {
    return within(target.current, target.latest);
  }
  if (target.kind === 'updated') return within(target.from, target.current);
  return all.filter((release) => release.version === target.current);
}

export function peekReleases(): Release[] | undefined {
  return releases;
}

export function loadReleases(fetcher: typeof fetch = fetch): Promise<Release[] | undefined> {
  if (releases) return Promise.resolve(releases);
  releasesPending ??= (async () => {
    try {
      const res = await fetcher(RELEASES_URL, {
        signal: AbortSignal.timeout(RELEASES_TIMEOUT_MS),
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'nbtca-prompt' },
      });
      if (!res.ok) return undefined;
      releases = parseReleases(await res.json());
      return releases;
    } catch {
      return undefined;
    } finally {
      releasesPending = undefined;
    }
  })();
  return releasesPending;
}

/** True when this copy runs from npx's cache, where a global install would not replace it. */
export function runsFromNpx(file = fileURLToPath(import.meta.url)): boolean {
  return /[\\/]_npx[\\/]/.test(file);
}

export const INSTALL_ARGS = ['install', '--global', '@nbtca/prompt@latest'] as const;

/** Runs the global npm install in the foreground terminal and resolves with its exit code. */
export function installLatest(): Promise<number> {
  return new Promise((resolve) => {
    // Node refuses to spawn npm.cmd without a shell; the arguments are constants.
    const windows = process.platform === 'win32';
    const child = spawn(windows ? 'npm.cmd' : 'npm', INSTALL_ARGS, {
      stdio: 'inherit',
      shell: windows,
    });
    child.once('error', () => {
      resolve(127);
    });
    child.once('close', (code) => {
      resolve(code ?? 1);
    });
  });
}

export function resetUpdateNoticeForTests(): void {
  notice = undefined;
  releases = undefined;
  releasesPending = undefined;
}
