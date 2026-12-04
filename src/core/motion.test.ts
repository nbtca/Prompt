import { describe, it, expect, vi } from 'vitest';
import chalk from 'chalk';
import {
  animateFor,
  confirmation,
  easeOut,
  needsFrame,
  typeReveal,
  materializeBraille,
} from './motion.js';
import { stripAnsi } from './text.js';

describe('typeReveal', () => {
  it('reduced motion writes all lines in a single call', async () => {
    const out: string[] = [];
    await typeReveal(['a', 'b', 'c'], { reducedMotion: true, write: (s) => out.push(s) });
    expect(out).toEqual(['a\nb\nc\n']);
  });

  it('animated mode writes one line per call', async () => {
    const out: string[] = [];
    await typeReveal(['a', 'b'], { reducedMotion: false, stepMs: 0, write: (s) => out.push(s) });
    expect(out).toEqual(['a\n', 'b\n']);
  });
  it('writes the remaining lines at once when skipped', async () => {
    const out: string[] = [];
    const skip = new AbortController();
    await typeReveal(['a', 'b', 'c'], {
      reducedMotion: false,
      stepMs: 10_000,
      signal: skip.signal,
      write: (s) => {
        out.push(s);
        skip.abort();
      },
    });
    expect(out).toEqual(['a\n', 'b\nc\n']);
  });
});

describe('materializeBraille', () => {
  const art = '⠋⠉\n⢀⣀';

  it('reduced motion writes the finished art in a single call', async () => {
    const out: string[] = [];
    await materializeBraille(art, (s) => s, { reducedMotion: true, write: (s) => out.push(s) });
    expect(out).toEqual([art + '\n']);
  });

  it('with no braille content, falls back to a single write regardless of motion', async () => {
    const out: string[] = [];
    await materializeBraille('plain text', (s) => s, {
      reducedMotion: false,
      write: (s) => out.push(s),
    });
    expect(out).toEqual(['plain text\n']);
  });

  it('animated mode writes multiple frames and the last frame matches the source art', async () => {
    const out: string[] = [];
    await materializeBraille(art, (s) => s, {
      reducedMotion: false,
      frames: 4,
      frameMs: 0,
      random: () => 0.5,
      write: (s) => out.push(s),
    });
    expect(out.length).toBeGreaterThan(1);
    const lastFrame = out[out.length - 1];
    expect(lastFrame).toBe(art + '\n');
  });

  it('jumps to the finished art when skipped', async () => {
    const out: string[] = [];
    const skip = new AbortController();
    const started = Date.now();
    await materializeBraille(art, (s) => s, {
      reducedMotion: false,
      frames: 12,
      frameMs: 10_000,
      random: () => 0.5,
      signal: skip.signal,
      write: (s) => {
        out.push(s);
        skip.abort();
      },
    });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(out.at(-1)).toBe(art + '\n');
  });

  it('dot count is non-decreasing across frames and never exceeds the source', async () => {
    const out: string[] = [];
    await materializeBraille(art, (s) => s, {
      reducedMotion: false,
      frames: 5,
      frameMs: 0,
      random: () => 0.5,
      write: (s) => out.push(s),
    });
    const dotsIn = (frame: string) =>
      stripAnsi(frame)
        .split('')
        .filter((ch) => {
          const code = ch.codePointAt(0) ?? 0;
          return code > 0x2800 && code <= 0x28ff;
        }).length;
    const counts = out.filter((s) => s.endsWith('\n')).map(dotsIn);
    for (let i = 1; i < counts.length; i++) {
      expect(counts[i]).toBeGreaterThanOrEqual(counts[i - 1] ?? 0);
    }
    expect(counts[counts.length - 1]).toBe(dotsIn(art + '\n'));
  });
});

describe('materializeBraille painters', () => {
  const art = '⠋⠉\n⢀⣀';

  it('paints the in-between frames cheaply and only the last one in full', async () => {
    const out: string[] = [];
    await materializeBraille(art, (s) => `FULL<${s}>`, {
      paintProgress: (s) => `FLAT<${s}>`,
      reducedMotion: false,
      frames: 4,
      frameMs: 0,
      write: (s) => out.push(s),
      random: () => 0,
    });
    const painted = out.filter((line) => line.includes('<'));
    expect(painted).toHaveLength(4);
    for (const frame of painted.slice(0, -1)) expect(frame.startsWith('FLAT<')).toBe(true);
    expect(painted[painted.length - 1]?.startsWith('FULL<')).toBe(true);
  });

  it('falls back to the full painter when no progress painter is given', async () => {
    const out: string[] = [];
    await materializeBraille(art, (s) => `FULL<${s}>`, {
      reducedMotion: false,
      frames: 3,
      frameMs: 0,
      write: (s) => out.push(s),
      random: () => 0,
    });
    for (const frame of out.filter((line) => line.includes('<'))) {
      expect(frame.startsWith('FULL<')).toBe(true);
    }
  });
});

describe('easeOut', () => {
  it('starts at 0, moves fast early, and settles at 1', () => {
    expect(easeOut(1000, 400, 1000, false)).toBe(0);
    expect(easeOut(1000, 400, 1200, false)).toBeCloseTo(0.875);
    expect(easeOut(1000, 400, 1400, false)).toBe(1);
    expect(easeOut(1000, 400, 9000, false)).toBe(1);
  });

  it('is already finished when motion is reduced or nothing started', () => {
    expect(easeOut(1000, 400, 1000, true)).toBe(1);
    expect(easeOut(undefined, 400, 1000, false)).toBe(1);
  });
});

describe('needsFrame', () => {
  it('asks for one settled frame after the animation ends, then stops', async () => {
    const capabilities = await import('./capabilities.js');
    const spy = vi.spyOn(capabilities, 'getCapabilities').mockReturnValue({
      isTTY: true,
      unicode: true,
      color: true,
      reducedMotion: false,
      motion: 'full',
    });
    try {
      animateFor(100, 1000);
      expect(needsFrame(1050)).toBe(true);
      expect(needsFrame(1101)).toBe(true);
      expect(needsFrame(1102)).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('confirmation', () => {
  it('holds the success color, fades toward gray, then settles gray', () => {
    const level = chalk.level;
    chalk.level = 3;
    try {
      const at = 1000;
      const hold = confirmation('Saved', at, at + 100, 'full');
      const fading = confirmation('Saved', at, at + 1320, 'full');
      const settled = confirmation('Saved', at, at + 5000, 'full');
      expect(hold).toContain('\u001b[38;2;34;197;94m');
      expect(fading).not.toBe(hold);
      expect(fading).not.toBe(settled);
      expect(settled).toContain('\u001b[38;2;124;133;148m');
      expect(stripAnsi(fading)).toBe('Saved');
    } finally {
      chalk.level = level;
    }
  });

  it('fades at the basic level too, and stays in the success color without motion', () => {
    const level = chalk.level;
    chalk.level = 3;
    try {
      expect(confirmation('Saved', 1000, 1320, 'basic')).not.toBe(
        confirmation('Saved', 1000, 5000, 'basic'),
      );
      expect(confirmation('Saved', 1000, 9000, 'none')).toBe(
        confirmation('Saved', 1000, 1000, 'none'),
      );
    } finally {
      chalk.level = level;
    }
  });
});
