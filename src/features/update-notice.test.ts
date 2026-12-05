import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  UPDATE_STATE_FILE,
  markInstalled,
  parseReleaseBody,
  parseReleases,
  peekUpdateNotice,
  releasesFor,
  resetUpdateNoticeForTests,
  runsFromNpx,
  skipVersion,
  startUpdateCheck,
  updateChecksDisabled,
} from './update-notice.js';

const latest = (version: string) =>
  vi.fn<typeof fetch>(() =>
    Promise.resolve(new Response(JSON.stringify({ version }), { status: 200 })),
  );

let dir: string;
const env = {};
const day = 24 * 3_600_000;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nbtca-update-'));
  resetUpdateNoticeForTests();
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const state = () =>
  JSON.parse(fs.readFileSync(path.join(dir, UPDATE_STATE_FILE), 'utf8')) as Record<string, unknown>;

describe('startUpdateCheck', () => {
  it('offers a newer version and remembers when it asked', async () => {
    const changed = vi.fn();
    const fetcher = latest('1.7.0');
    await startUpdateCheck(changed, { dir, current: '1.6.9', fetcher, now: () => 1000, env });
    expect(peekUpdateNotice()).toEqual({
      kind: 'available',
      current: '1.6.9',
      latest: '1.7.0',
      appearedAt: 1000,
    });
    expect(changed).toHaveBeenCalledTimes(2);
    expect(state()).toMatchObject({ checkedAt: 1000, latest: '1.7.0', lastRun: '1.6.9' });
  });

  it('uses the cached answer for a day without asking npm', async () => {
    const fetcher = latest('1.7.0');
    await startUpdateCheck(vi.fn(), { dir, current: '1.6.9', fetcher, now: () => 0, env });
    resetUpdateNoticeForTests();
    await startUpdateCheck(vi.fn(), { dir, current: '1.6.9', fetcher, now: () => day - 1, env });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(peekUpdateNotice()).toMatchObject({ kind: 'available', latest: '1.7.0' });
  });

  it('welcomes the first launch of a new version once', async () => {
    const fetcher = latest('1.6.9');
    await startUpdateCheck(vi.fn(), { dir, current: '1.6.8', fetcher, now: () => 0, env });
    expect(peekUpdateNotice()).toMatchObject({ kind: 'available', latest: '1.6.9' });
    resetUpdateNoticeForTests();
    await startUpdateCheck(vi.fn(), { dir, current: '1.6.9', fetcher, now: () => 1, env });
    expect(peekUpdateNotice()).toEqual({ kind: 'updated', from: '1.6.8', current: '1.6.9' });
    resetUpdateNoticeForTests();
    await startUpdateCheck(vi.fn(), { dir, current: '1.6.9', fetcher, now: () => 2, env });
    expect(peekUpdateNotice()).toEqual({ kind: 'current', current: '1.6.9' });
  });

  it('stays quiet about a skipped version until a newer one appears', async () => {
    await startUpdateCheck(vi.fn(), {
      dir,
      current: '1.6.9',
      fetcher: latest('1.7.0'),
      now: () => 0,
      env,
    });
    skipVersion('1.7.0', dir);
    expect(peekUpdateNotice()).toEqual({ kind: 'current', current: '1.6.9' });
    resetUpdateNoticeForTests();
    await startUpdateCheck(vi.fn(), {
      dir,
      current: '1.6.9',
      fetcher: latest('1.7.1'),
      now: () => day,
      env,
    });
    expect(peekUpdateNotice()).toMatchObject({ kind: 'available', latest: '1.7.1' });
  });

  it('says to restart after an install instead of offering it again', async () => {
    await startUpdateCheck(vi.fn(), {
      dir,
      current: '1.6.9',
      fetcher: latest('1.7.0'),
      now: () => 0,
      env,
    });
    markInstalled('1.7.0');
    expect(peekUpdateNotice()).toEqual({ kind: 'installed', current: '1.6.9', latest: '1.7.0' });
  });

  it('never asks npm in CI or when turned off, and ignores a failed answer', async () => {
    const fetcher = latest('9.9.9');
    await startUpdateCheck(vi.fn(), { dir, current: '1.6.9', fetcher, env: { CI: 'true' } });
    expect(fetcher).not.toHaveBeenCalled();
    expect(updateChecksDisabled({ NBTCA_NO_UPDATE_CHECK: '1' })).toBe(true);
    const failing = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('offline')));
    await startUpdateCheck(vi.fn(), { dir, current: '1.6.9', fetcher: failing, env });
    expect(peekUpdateNotice()).toEqual({ kind: 'current', current: '1.6.9' });
    expect(state()).not.toHaveProperty('checkedAt');
  });

  it('ignores a corrupt or hostile state file', async () => {
    fs.writeFileSync(
      path.join(dir, UPDATE_STATE_FILE),
      JSON.stringify({ latest: '\u001b[31m9.9.9', lastRun: 7, checkedAt: 'soon' }),
    );
    await startUpdateCheck(vi.fn(), {
      dir,
      current: '1.6.9',
      fetcher: latest('1.6.9'),
      now: () => 0,
      env,
    });
    expect(peekUpdateNotice()).toEqual({ kind: 'current', current: '1.6.9' });
  });
});

const body = [
  "## What's Changed",
  '* feat(tui): export the exam calendar from the exams page by @someone in https://github.com/nbtca/Prompt/pull/135',
  '* fix(exams): export scheduled exams when some lack a time by @someone in https://github.com/nbtca/Prompt/pull/138',
  '* docs: rewrite the README by @someone in https://github.com/nbtca/Prompt/pull/129',
  '* release: Prompt 1.6.9 by @someone in https://github.com/nbtca/Prompt/pull/140',
  '* perf!: draw \u001b[2Jfewer frames',
  '',
  '**Full Changelog**: https://github.com/nbtca/Prompt/compare/v1.6.8...v1.6.9',
].join('\r\n');

describe('release notes', () => {
  it('keeps the user-facing lines and drops authors, links, docs and release PRs', () => {
    expect(parseReleaseBody(body)).toEqual([
      { kind: 'feat', text: 'export the exam calendar from the exams page' },
      { kind: 'fix', text: 'export scheduled exams when some lack a time' },
      { kind: 'perf', text: 'draw fewer frames' },
    ]);
  });

  it('reads published releases and picks the ones a notice covers', () => {
    const releases = parseReleases([
      { tag_name: 'v1.7.1', published_at: '2026-12-06T00:00:00Z', body },
      { tag_name: 'v1.7.0', body: '' },
      { tag_name: 'v1.8.0-beta', body },
      { tag_name: 'v1.6.9', draft: true, body },
      { tag_name: 'v1.6.9', body },
      'junk',
    ]);
    expect(releases.map((release) => release.version)).toEqual(['1.7.1', '1.7.0', '1.6.9']);
    const versions = (notice: Parameters<typeof releasesFor>[0]) =>
      releasesFor(notice, releases).map((release) => release.version);
    expect(
      versions({ kind: 'available', current: '1.6.9', latest: '1.7.1', appearedAt: 0 }),
    ).toEqual(['1.7.1', '1.7.0']);
    expect(versions({ kind: 'updated', from: '1.6.9', current: '1.7.0' })).toEqual(['1.7.0']);
    expect(versions({ kind: 'current', current: '1.6.9' })).toEqual(['1.6.9']);
    expect(parseReleases({ message: 'rate limited' })).toEqual([]);
  });
});

it('recognizes a copy that npx unpacked', () => {
  expect(runsFromNpx('/home/a/.npm/_npx/1a2b/node_modules/@nbtca/prompt/dist/x.js')).toBe(true);
  expect(runsFromNpx('/usr/local/lib/node_modules/@nbtca/prompt/dist/x.js')).toBe(false);
});
