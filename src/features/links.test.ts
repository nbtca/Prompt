import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChildProcess, spawn } from 'child_process';
import type * as ChildProcessModule from 'child_process';
import { setLanguage } from '../i18n/index.js';
import { launchBrowserUrl, openUrlInBrowser } from './links.js';

vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof ChildProcessModule>()),
  spawn: vi.fn(),
}));

beforeEach(() => {
  setLanguage('en');
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(spawn).mockReset();
  vi.restoreAllMocks();
});

function launcherWithExitCode(exitCode: number): ChildProcess {
  const child = new ChildProcess();
  Object.defineProperty(child, 'exitCode', { value: exitCode, configurable: true });
  return child;
}

async function startLaunch(child: ChildProcess): Promise<{ result: Promise<boolean> }> {
  vi.mocked(spawn).mockReturnValueOnce(child);
  const result = launchBrowserUrl('https://nbtca.space');
  await Promise.resolve();
  return { result };
}

describe('launchBrowserUrl', () => {
  it('hands a webcal subscription to the system handler, and refuses other schemes', async () => {
    const child = new ChildProcess();
    vi.mocked(spawn).mockReturnValueOnce(child);
    const result = launchBrowserUrl('webcal://ical.nbtca.space');
    await Promise.resolve();
    child.emit('close', 0, null);
    await expect(result).resolves.toBe(true);
    expect(vi.mocked(spawn).mock.calls[0]?.[1]).toContain('webcal://ical.nbtca.space');
    await expect(launchBrowserUrl('file:///etc/passwd')).resolves.toBe(false);
  });

  it('accepts a launcher that closes successfully', async () => {
    const child = new ChildProcess();
    const { result } = await startLaunch(child);

    child.emit('close', 0, null);

    await expect(result).resolves.toBe(true);
    expect(child.listenerCount('close')).toBe(0);
    expect(child.listenerCount('error')).toBe(0);
  });

  it('rejects a launcher that closes with a nonzero code', async () => {
    const child = new ChildProcess();
    const { result } = await startLaunch(child);

    child.emit('close', 3, null);

    await expect(result).resolves.toBe(false);
    expect(child.listenerCount('close')).toBe(0);
    expect(child.listenerCount('error')).toBe(0);
  });

  it('rejects a launcher error', async () => {
    const child = new ChildProcess();
    const { result } = await startLaunch(child);

    child.emit('error', new Error('launcher failed'));

    await expect(result).resolves.toBe(false);
    expect(child.listenerCount('close')).toBe(0);
    expect(child.listenerCount('error')).toBe(0);
  });

  it('accepts a launcher that remains active past the settle window', async () => {
    vi.useFakeTimers();
    const child = new ChildProcess();
    const { result } = await startLaunch(child);

    await vi.advanceTimersByTimeAsync(1000);

    await expect(result).resolves.toBe(true);
    expect(child.listenerCount('close')).toBe(0);
    expect(child.listenerCount('error')).toBe(0);
  });

  it('uses an exit code already available when open resolves', async () => {
    vi.mocked(spawn).mockReturnValueOnce(launcherWithExitCode(4));

    await expect(launchBrowserUrl('https://nbtca.space')).resolves.toBe(false);
  });
});

describe('openUrlInBrowser', () => {
  it('returns true when the browser command starts', async () => {
    vi.mocked(spawn).mockReturnValueOnce(launcherWithExitCode(0));

    await expect(openUrlInBrowser('https://nbtca.space')).resolves.toBe(true);
    expect(spawn).toHaveBeenCalledWith(
      expect.any(String),
      expect.arrayContaining(['https://nbtca.space']),
      expect.objectContaining({ detached: true }),
    );
  });

  it('prints the exact manual URL when the browser command fails', async () => {
    vi.mocked(spawn).mockImplementationOnce(() => {
      throw new Error('no browser');
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(openUrlInBrowser('https://nbtca.space/repair')).resolves.toBe(false);
    expect(error.mock.calls.flat().join('\n')).toContain('Failed to open browser');
    expect(error.mock.calls.flat().join('\n')).toContain('https://nbtca.space/repair');
  });
});
