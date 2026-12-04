import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { ansi } from '../core/canvas.js';
import type * as Preferences from '../config/preferences.js';
import type * as Capabilities from '../core/capabilities.js';

const homeLoad = vi.hoisted(() => vi.fn());
const dispose = vi.hoisted(() => vi.fn());
const homeRender = vi.hoisted(() => vi.fn(() => ['Home']));
const homeFooter = vi.hoisted(() => vi.fn(() => 'Footer'));

vi.mock('./tabs.js', () => ({
  getAppTabs: () => [{ id: 'home', title: 'Home' }],
}));

vi.mock('./views/home.js', () => ({
  homeView: {
    id: 'home',
    title: 'Home',
    load: homeLoad,
    render: homeRender,
    footerHint: homeFooter,
    scrollsBody: () => true,
    dispose,
  },
}));

vi.mock('./views/schedule.js', () => ({
  scheduleView: { id: 'schedule', title: 'Schedule', render: () => [], dispose },
}));

vi.mock('./views/docs.js', () => ({
  docsView: { id: 'docs', title: 'Docs', render: () => [], dispose },
}));

vi.mock('./views/events.js', () => ({
  eventsView: { id: 'events', title: 'Events', render: () => [], dispose },
}));

vi.mock('./views/settings.js', () => ({
  settingsView: { id: 'settings', title: 'Settings', render: () => [], dispose },
}));

vi.mock('../config/preferences.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Preferences>()),
  needsOnboarding: () => false,
}));

vi.mock('../core/capabilities.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Capabilities>();
  return {
    ...actual,
    getCapabilities: () => ({ ...actual.getCapabilities(), reducedMotion: true, motion: 'none' }),
  };
});

const { runApp } = await import('./app.js');

describe('runApp terminal lifecycle', () => {
  const originalStdinTty = process.stdin.isTTY;
  const originalStdoutTty = process.stdout.isTTY;
  const originalSetRawMode = Object.getOwnPropertyDescriptor(process.stdin, 'setRawMode');
  const originalExitCode = process.exitCode;
  let stdoutWrite: MockInstance<typeof process.stdout.write>;
  let stdinResume: MockInstance<typeof process.stdin.resume>;
  let stdinPause: MockInstance<typeof process.stdin.pause>;
  let setRawMode: ReturnType<typeof vi.fn>;
  let signal: AbortSignal | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    homeRender.mockReturnValue(['Home']);
    signal = undefined;
    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    setRawMode = vi.fn();
    Object.defineProperty(process.stdin, 'setRawMode', {
      value: setRawMode,
      configurable: true,
    });
    stdoutWrite = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    stdinResume = vi.spyOn(process.stdin, 'resume').mockImplementation(() => process.stdin);
    stdinPause = vi.spyOn(process.stdin, 'pause').mockImplementation(() => process.stdin);
    homeLoad.mockImplementation(
      (ctx: { signal?: AbortSignal }) =>
        new Promise<void>((resolve) => {
          signal = ctx.signal;
          if (signal?.aborted) resolve();
          else
            signal?.addEventListener(
              'abort',
              () => {
                resolve();
              },
              { once: true },
            );
        }),
    );
  });

  afterEach(() => {
    stdoutWrite.mockRestore();
    stdinResume.mockRestore();
    stdinPause.mockRestore();
    Object.defineProperty(process.stdin, 'isTTY', {
      value: originalStdinTty,
      configurable: true,
    });
    Object.defineProperty(process.stdout, 'isTTY', {
      value: originalStdoutTty,
      configurable: true,
    });
    if (originalSetRawMode) Object.defineProperty(process.stdin, 'setRawMode', originalSetRawMode);
    else Reflect.deleteProperty(process.stdin, 'setRawMode');
    process.exitCode = originalExitCode;
  });

  function writtenOutput(): string {
    return stdoutWrite.mock.calls.map(([value]) => String(value)).join('');
  }

  it('aborts pending view loads and restores the terminal when q quits', async () => {
    const running = runApp();

    process.stdin.emit('data', Buffer.from('q'));
    await running;

    expect(signal?.aborted).toBe(true);
    expect(setRawMode.mock.calls).toEqual([[true], [false]]);
    expect(writtenOutput().split(ansi.leaveAlt)).toHaveLength(2);
    expect(writtenOutput()).toContain(ansi.showCursor + ansi.leaveAlt);
    expect(process.exitCode).toBe(originalExitCode);
  });

  it.each([
    ['raw Ctrl-C', () => process.stdin.emit('data', Buffer.from('\x03'))],
    ['SIGINT', () => process.emit('SIGINT')],
  ] as const)('exits with signal status on %s', async (_label, stop) => {
    const running = runApp();

    stop();
    await running;

    expect(signal?.aborted).toBe(true);
    expect(process.exitCode).toBe(130);
    expect(setRawMode.mock.calls).toEqual([[true], [false]]);
    expect(writtenOutput().split(ansi.leaveAlt)).toHaveLength(2);
  });

  it.each([
    ['SIGTERM', 143],
    ['SIGHUP', 129],
  ] as const)('restores the terminal exactly once on %s', async (terminationSignal, exitCode) => {
    const running = runApp();

    process.emit(terminationSignal);
    await running;

    expect(signal?.aborted).toBe(true);
    expect(process.exitCode).toBe(exitCode);
    expect(setRawMode.mock.calls).toEqual([[true], [false]]);
    expect(writtenOutput().split(ansi.leaveAlt)).toHaveLength(2);
  });

  it('turns paste and focus reporting on while running and off on exit', async () => {
    const running = runApp();
    process.stdin.emit('data', Buffer.from('q'));
    await running;
    const output = writtenOutput();
    expect(output.indexOf(ansi.pasteOn)).toBeLessThan(output.indexOf(ansi.pasteOff));
    expect(output.indexOf(ansi.focusOn)).toBeLessThan(output.indexOf(ansi.focusOff));
  });

  it('stays open on Esc at Home and ignores focus reports', async () => {
    const running = runApp();
    process.stdin.emit('data', Buffer.from('\x1b[O'));
    process.stdin.emit('data', Buffer.from('\x1b[I'));
    process.stdin.emit('data', Buffer.from('\x1b'));
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(signal?.aborted).toBe(false);
    process.stdin.emit('data', Buffer.from('q'));
    await running;
    expect(signal?.aborted).toBe(true);
  });

  it('wraps every frame in synchronized output so terminals never paint half of one', async () => {
    const running = runApp();
    process.stdin.emit('data', Buffer.from('q'));
    await running;
    const frames = stdoutWrite.mock.calls
      .map(([chunk]) => String(chunk))
      .filter((chunk) => chunk.includes(ansi.home) || chunk.includes('\x1b[2;1H'));
    expect(frames.length).toBeGreaterThan(0);
    for (const frame of frames) {
      expect(frame.startsWith(ansi.beginSync)).toBe(true);
      expect(frame.endsWith(ansi.endSync)).toBe(true);
    }
  });

  it('scrolls the help overlay and quits from it', async () => {
    const rows = Object.getOwnPropertyDescriptor(process.stdout, 'rows');
    const columns = Object.getOwnPropertyDescriptor(process.stdout, 'columns');
    Object.defineProperty(process.stdout, 'rows', { value: 12, configurable: true });
    Object.defineProperty(process.stdout, 'columns', { value: 40, configurable: true });
    const { t } = await import('../i18n/index.js');
    try {
      const running = runApp();
      const start = writtenOutput().length;
      process.stdin.emit('data', Buffer.from('?'));
      const beforeScroll = writtenOutput().slice(start);
      process.stdin.emit('data', Buffer.from('\x1b[F'));
      const afterScroll = writtenOutput().slice(start + beforeScroll.length);
      process.stdin.emit('data', Buffer.from('q'));
      await running;

      expect(beforeScroll).toContain(t().help.title);
      expect(beforeScroll).not.toContain(t().help.quit);
      expect(afterScroll).toContain(t().help.quit);
      expect(afterScroll).toContain('100%');
      expect(signal?.aborted).toBe(true);
    } finally {
      if (rows) Object.defineProperty(process.stdout, 'rows', rows);
      else Reflect.deleteProperty(process.stdout, 'rows');
      if (columns) Object.defineProperty(process.stdout, 'columns', columns);
      else Reflect.deleteProperty(process.stdout, 'columns');
    }
  });

  it('shows overflow and scrolls the home body with arrow keys', async () => {
    const rows = Object.getOwnPropertyDescriptor(process.stdout, 'rows');
    const columns = Object.getOwnPropertyDescriptor(process.stdout, 'columns');
    Object.defineProperty(process.stdout, 'rows', { value: 12, configurable: true });
    Object.defineProperty(process.stdout, 'columns', { value: 40, configurable: true });
    homeRender.mockReturnValue(Array.from({ length: 10 }, (_, index) => `Line ${index + 1}`));
    try {
      const running = runApp();
      expect(homeFooter).toHaveBeenLastCalledWith(1, 40, true);
      expect(writtenOutput()).toContain('0%');
      const start = writtenOutput().length;
      process.stdin.emit('data', Buffer.from('\x1b[B'));
      expect(writtenOutput().slice(start)).toContain('Line 8');
      expect(writtenOutput().slice(start)).toContain('33%');
      process.stdin.emit('data', Buffer.from('q'));
      await running;
    } finally {
      if (rows) Object.defineProperty(process.stdout, 'rows', rows);
      else Reflect.deleteProperty(process.stdout, 'rows');
      if (columns) Object.defineProperty(process.stdout, 'columns', columns);
      else Reflect.deleteProperty(process.stdout, 'columns');
    }
  });
});
