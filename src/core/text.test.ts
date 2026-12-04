import { describe, it, expect } from 'vitest';
import {
  clipAnsiToVisualWidth,
  excerptAround,
  padEndV,
  sanitizeTerminalLine,
  sanitizeTerminalText,
  stripAnsi,
  truncate,
  truncateStart,
  visualWidth,
  wrapAnsiWithIndent,
  wrapAnsiToVisualWidth,
} from './text.js';

describe('visualWidth', () => {
  it('counts plain ASCII as 1 column each', () => {
    expect(visualWidth('hello')).toBe(5);
  });

  it('counts CJK characters as 2 columns each', () => {
    expect(visualWidth('张明俊')).toBe(6);
  });

  it('counts a common emoji as 2 columns, not 1', () => {
    expect(visualWidth('🎉')).toBe(2);
  });

  it('matches real terminal rendering for an emoji + CJK event title', () => {
    expect(visualWidth('🎉张明俊的生日')).toBe(14);
  });

  it('honors emoji presentation selectors', () => {
    const withSelector = '\u{2764}\u{FE0F}';
    const withoutSelector = '\u{2764}';
    expect(visualWidth(withSelector)).toBe(2);
    expect(visualWidth(withoutSelector)).toBe(1);
  });

  it('counts a joined emoji family as one terminal glyph', () => {
    expect(visualWidth('👨‍👩‍👧')).toBe(2);
  });

  it('does not allocate a column to combining marks', () => {
    expect(visualWidth('e\u0301')).toBe(1);
  });

  it('ignores ANSI escape codes', () => {
    expect(visualWidth('\x1b[1m\x1b[31mhi\x1b[0m')).toBe(2);
  });

  it('treats OSC 8 hyperlinks as zero-width terminal controls', () => {
    const linked = '\x1b]8;;https://example.com\x07link\x1b]8;;\x07';
    expect(stripAnsi(linked)).toBe('link');
    expect(visualWidth(linked)).toBe(4);
  });
});

describe('padEndV', () => {
  it('pads based on real visual width, including emoji', () => {
    const padded = padEndV('🎉hi', 10);
    expect(visualWidth(padded)).toBe(10);
  });
});

describe('truncate', () => {
  it('accounts for emoji width when truncating', () => {
    const result = truncate('🎉张明俊的生日', 8);
    expect(visualWidth(stripAnsi(result))).toBeLessThanOrEqual(8);
  });

  it('never splits a joined emoji', () => {
    expect(truncate('a👨‍👩‍👧bc', 4)).toBe('a...');
  });
});

describe('truncateStart', () => {
  it('keeps the editable end of a narrow value visible', () => {
    expect(truncateStart('student@example.com', 10, '<')).toBe('<ample.com');
  });
});

describe('clipAnsiToVisualWidth', () => {
  it('clips styled text without splitting grapheme clusters', () => {
    const source = '\x1b[36ma👨‍👩‍👧b\x1b[0m';
    const clipped = clipAnsiToVisualWidth(source, 2);
    expect(stripAnsi(clipped)).toBe('a');
    expect(visualWidth(clipped)).toBe(1);
  });

  it('clips OSC 8 links without splitting or leaking the control sequence', () => {
    const source = '\x1b]8;;https://example.com\x07link\x1b]8;;\x07';
    const clipped = clipAnsiToVisualWidth(source, 2);
    expect(stripAnsi(clipped)).toBe('li');
    expect(clipped).toMatch(/^\x1b\]8;;https:\/\/example\.com\x07/);
    expect(clipped).toMatch(/\x1b\]8;;\x07$/);
  });
});

describe('wrapAnsiToVisualWidth', () => {
  it('never ends a line with an opening quote or starts one with a closing quote', () => {
    const lines = wrapAnsiToVisualWidth('一二三四五六七“八九”十一二三四五', 16);
    expect(lines.every((line) => !line.endsWith('“') && !line.startsWith('”'))).toBe(true);
    expect(lines.join('')).toBe('一二三四五六七“八九”十一二三四五');
  });

  it('preserves styled Chinese text across wrapped lines', () => {
    const source = '中文正文不会被截断';
    const lines = wrapAnsiToVisualWidth(`\x1b[36m${source}\x1b[39m`, 6);

    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => visualWidth(line) <= 6)).toBe(true);
    expect(stripAnsi(lines.join(''))).toBe(source);
    expect(lines.every((line) => line.includes('\x1b['))).toBe(true);
  });

  it('breaks inside a CJK run instead of back at an earlier space', () => {
    expect(wrapAnsiToVisualWidth('从 2002 年创立至今，每一代都在调整', 16)).toEqual([
      '从 2002 年创立至',
      '今，每一代都在调',
      '整',
    ]);
    expect(wrapAnsiToVisualWidth('见 PATH 里的目录', 8)).toEqual(['见 PATH', '里的目录']);
    expect(wrapAnsiToVisualWidth('跑的不是 curl，而是', 13)).toEqual(['跑的不是', 'curl，而是']);
  });

  it('breaks English text at whitespace when possible', () => {
    expect(wrapAnsiToVisualWidth('alpha beta gamma', 10)).toEqual(['alpha beta', 'gamma']);
  });

  it('keeps combining and joined graphemes intact', () => {
    expect(wrapAnsiToVisualWidth('e\u0301👨‍👩‍👧x', 2)).toEqual(['e\u0301', '👨‍👩‍👧', 'x']);
  });

  it('wraps OSC 8 links as complete, independently closed terminal lines', () => {
    const source = '\x1b]8;;https://example.com\x07link\x1b]8;;\x07';
    const lines = wrapAnsiToVisualWidth(source, 2);
    expect(lines.map(stripAnsi)).toEqual(['li', 'nk']);
    expect(lines.every((line) => line.endsWith('\x1b]8;;\x07'))).toBe(true);
  });
});

describe('wrapAnsiToVisualWidth kinsoku', () => {
  it('keeps a two-em dash on one line', () => {
    const text = '多数时候不用特意去查——正文里带链接的名词点开就是解释。';
    for (let width = 8; width <= 40; width += 1) {
      for (const line of wrapAnsiToVisualWidth(text, width))
        expect(line.startsWith('—')).toBe(false);
    }
  });

  const sentence = '从创立到四部门的演变，关键节点直链存档原件；附历届领导表。';

  it('never leaves closing punctuation alone at the start of a line', () => {
    for (let width = 8; width <= 60; width += 1) {
      const lines = wrapAnsiToVisualWidth(sentence, width);
      for (const line of lines) {
        expect(line.startsWith('。')).toBe(false);
        expect(line.startsWith('，')).toBe(false);
        expect(line.startsWith('；')).toBe(false);
      }
    }
  });

  it('never ends a line on an opening bracket', () => {
    const text = '本次活动（如 CA101 讲座）安排如下，请注意时间。';
    for (let width = 8; width <= 40; width += 1) {
      for (const line of wrapAnsiToVisualWidth(text, width)) {
        expect(/[（([]$/.test(line)).toBe(false);
      }
    }
  });

  it('holds every line inside the width while doing so', () => {
    for (let width = 8; width <= 60; width += 1) {
      for (const line of wrapAnsiToVisualWidth(sentence, width)) {
        expect(visualWidth(line)).toBeLessThanOrEqual(width);
      }
    }
  });
});

describe('wrapAnsiWithIndent', () => {
  it('keeps the indent and wraps before the right margin', () => {
    const lines = wrapAnsiWithIndent('word '.repeat(16).trim(), 80, '   ');

    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line.startsWith('   ')).toBe(true);
      expect(visualWidth(line)).toBeLessThanOrEqual(77);
    }
  });

  it('drops an indent that would overflow a wide grapheme', () => {
    const lines = wrapAnsiWithIndent('界abc', 4, '   ');

    expect(lines.every((line) => visualWidth(line) <= 4)).toBe(true);
    expect(lines.join('')).toBe('界abc');
  });
});

describe('sanitizeTerminalText', () => {
  it('removes terminal escape and control sequences from untrusted text', () => {
    const source = 'safe\u001B]52;c;YWJj\u0007\u001B[31mred\u001B[0m\u0000\u0008\rnext';
    expect(sanitizeTerminalText(source)).toBe('safered\nnext');
  });

  it('preserves printable Unicode, newlines, and tabs', () => {
    expect(sanitizeTerminalText('课程\n\tRoom 1')).toBe('课程\n\tRoom 1');
  });

  it('collapses untrusted single-line fields', () => {
    expect(sanitizeTerminalLine(' title\n\tlocation \u001B[31m')).toBe('title location');
  });
});

describe('excerptAround', () => {
  const text = '机房在教学楼三楼，开放时间为每周一到周五的晚上，如需使用打印机请提前预约并自带纸张';

  it('keeps text that already fits', () => {
    expect(excerptAround('short 打印', '打印', 20)).toBe('short 打印');
  });

  it('moves the window so the match stays visible', () => {
    const out = excerptAround(text, '打印', 24);
    expect(out).toContain('打印');
    expect(out.startsWith('...')).toBe(true);
    expect(out.endsWith('...')).toBe(true);
    expect(visualWidth(out)).toBeLessThanOrEqual(24);
  });

  it('matches case-insensitively and falls back to the start', () => {
    const english = 'The lab opens every weekday evening and the Printer needs paper from you';
    expect(excerptAround(english, 'printer', 30)).toContain('Printer');
    expect(excerptAround(english, 'missing', 20)).toBe(truncate(english, 20));
  });

  it('shows the tail without a trailing marker when the match is near the end', () => {
    const out = excerptAround(text, '纸张', 20);
    expect(out.endsWith('纸张')).toBe(true);
    expect(visualWidth(out)).toBeLessThanOrEqual(20);
  });

  it('never splits a grapheme', () => {
    const out = excerptAround(`${'👨‍👩‍👧 '.repeat(10)}needle`, 'needle', 14);
    expect(out).toContain('needle');
    const segments = Array.from(new Intl.Segmenter().segment(out), (part) => part.segment);
    expect(segments.filter((part) => part.includes('\u200d'))).not.toContain('👨‍👩‍');
    expect(visualWidth(out)).toBeLessThanOrEqual(14);
  });
});
