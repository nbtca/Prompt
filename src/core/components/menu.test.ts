import { describe, it, expect } from 'vitest';
import chalk from 'chalk';
import { parseKey, nextIndex, renderMenu, renderMenuOption, runMenu } from './menu.js';
import { stripAnsi, visualWidth } from '../text.js';
import { resetIconCache } from '../icons.js';

describe('parseKey', () => {
  it('maps arrow sequences', () => {
    expect(parseKey('\x1b[A')).toBe('up');
    expect(parseKey('\x1b[B')).toBe('down');
    expect(parseKey('\x1b[H')).toBe('home');
    expect(parseKey('\x1b[F')).toBe('end');
  });
  it('maps paging and common home/end sequences', () => {
    expect(parseKey('\x1b[5~')).toBe('pageUp');
    expect(parseKey('\x1b[6~')).toBe('pageDown');
    expect(parseKey('\x1b[1~')).toBe('home');
    expect(parseKey('\x1bOF')).toBe('end');
  });
  it('maps enter (CR and LF)', () => {
    expect(parseKey('\r')).toBe('enter');
    expect(parseKey('\n')).toBe('enter');
  });
  it('maps ctrl-c and bare esc to cancel', () => {
    expect(parseKey('\x03')).toBe('cancel');
    expect(parseKey('\x1b')).toBe('cancel');
  });
  it('maps the Vim keys advertised by classic menus without ambient input wrapping', () => {
    expect(parseKey('j')).toBe('down');
    expect(parseKey('k')).toBe('up');
    expect(parseKey('l')).toBe('enter');
    expect(parseKey('g')).toBe('home');
    expect(parseKey('G')).toBe('end');
    expect(parseKey('q')).toBe('cancel');
  });
  it('unknown input is none', () => {
    expect(parseKey('x')).toBe('none');
  });
  it('accepts a Buffer', () => {
    expect(parseKey(Buffer.from('\x1b[B'))).toBe('down');
  });
});

describe('nextIndex', () => {
  it('down wraps from last to first', () => {
    expect(nextIndex(2, 'down', 3)).toBe(0);
  });
  it('up wraps from first to last', () => {
    expect(nextIndex(0, 'up', 3)).toBe(2);
  });
  it('home and end jump to bounds', () => {
    expect(nextIndex(1, 'home', 3)).toBe(0);
    expect(nextIndex(1, 'end', 3)).toBe(2);
  });
  it('page keys move by a bounded viewport-sized step', () => {
    expect(nextIndex(8, 'pageUp', 20, 4)).toBe(4);
    expect(nextIndex(8, 'pageDown', 20, 4)).toBe(12);
    expect(nextIndex(18, 'pageDown', 20, 4)).toBe(19);
  });
  it('none keeps current', () => {
    expect(nextIndex(1, 'none', 3)).toBe(1);
  });
  it('empty list stays at 0', () => {
    expect(nextIndex(0, 'down', 0)).toBe(0);
  });
});

describe('renderMenu', () => {
  const state = {
    title: 'nbtca',
    options: [
      { value: 'events', label: 'Events', hint: '3 upcoming' },
      { value: 'docs', label: 'Docs', hint: 'wiki' },
    ],
    selectedIndex: 0,
    footer: 'up/down move',
  };

  function plain(): string[] {
    process.env['NBTCA_ICON_MODE'] = 'ascii';
    resetIconCache();
    const out = stripAnsi(renderMenu(state)).split('\n');
    process.env['NBTCA_ICON_MODE'] = 'unicode';
    resetIconCache();
    return out;
  }

  it('marks the selected option with the cursor glyph', () => {
    const lines = plain();
    const eventsLine = lines.find((l) => l.includes('Events'));
    const docsLine = lines.find((l) => l.includes('Docs'));
    expect(eventsLine).toContain('>');
    expect(docsLine).not.toContain('>');
  });

  it('includes the title and the footer', () => {
    const lines = plain();
    expect(lines[0]).toContain('nbtca');
    expect(lines[lines.length - 1]).toContain('up/down move');
  });

  it('renders hints for each option', () => {
    const lines = plain();
    expect(lines.some((l) => l.includes('3 upcoming'))).toBe(true);
    expect(lines.some((l) => l.includes('wiki'))).toBe(true);
  });

  it.each(['Log in to see my timetable', '登录查看我的完整个人课表'])(
    'wraps a complete selected option at twenty columns',
    (label) => {
      process.env['NBTCA_ICON_MODE'] = 'ascii';
      resetIconCache();
      try {
        const lines = renderMenu(
          {
            title: 'Schedule',
            options: [{ value: 'login', label }],
            selectedIndex: 0,
          },
          20,
        ).split('\n');
        const text = lines.map(stripAnsi).join('').replace(/\s/g, '');

        expect(lines.every((line) => visualWidth(line) <= 20)).toBe(true);
        expect(text).toContain(label.replace(/\s/g, ''));
        expect(lines.filter((line) => stripAnsi(line).includes('>'))).toHaveLength(1);
      } finally {
        process.env['NBTCA_ICON_MODE'] = 'unicode';
        resetIconCache();
      }
    },
  );
});

describe('runMenu', () => {
  it('resolves null when not attached to a TTY (vitest)', async () => {
    const result = await runMenu({
      title: 'nbtca',
      options: [{ value: 'events', label: 'Events' }],
    });
    expect(result).toBeNull();
  });
});

describe('renderMenu without a title', () => {
  const options = [
    { value: 'a', label: 'Log in' },
    { value: 'b', label: 'Cancel' },
  ];

  it('omits the heading and the blank line that followed it', () => {
    const withTitle = renderMenu({ title: 'Schedule', options, selectedIndex: 0 }).split('\n');
    const without = renderMenu({ options, selectedIndex: 0 }).split('\n');
    expect(without).toHaveLength(withTitle.length - 2);
    expect(stripAnsi(without[0] ?? '')).toContain('Log in');
    expect(stripAnsi(without.join('\n'))).not.toContain('Schedule');
  });
});

describe('renderMenu with a hint column', () => {
  const options = [
    { value: 'a', label: '09-26 19:00  Evening talk on Rust ownership', hint: 'Lab A302' },
    { value: 'b', label: '09-27 13:00  CTF', hint: 'Online' },
    { value: 'c', label: '10-06 18:30  NAS workshop', hint: 'Library room 305, third floor' },
  ].map((option) => ({ ...option, hintColumn: true }));

  function render(cols: number): string[] {
    return renderMenu({ options, selectedIndex: 0 }, cols).split('\n').map(stripAnsi);
  }

  it('keeps every hint in one column by truncating long labels and hints', () => {
    const lines = render(60);
    expect(lines).toHaveLength(3);
    expect(lines.every((line) => visualWidth(line) <= 60)).toBe(true);
    const starts = ['Lab A302', 'Online', 'Library'].map((hint, i) => lines[i]?.indexOf(hint));
    expect(starts.every((start) => start !== undefined && start > 0)).toBe(true);
    expect(new Set(starts).size).toBe(1);
    expect(lines[0]).toContain('…');
  });

  it('drops the hint column when a readable label no longer fits beside it', () => {
    const text = render(32).join('');
    expect(text).not.toContain('Online');
    expect(text.replace(/\s/g, '')).toContain('EveningtalkonRustownership');
  });

  it('keeps a summary column beside short labels instead of dropping it', () => {
    const docs = [
      {
        value: 'a',
        label: 'Join',
        hint: 'Anyone curious about computers is welcome here, students or not',
      },
      {
        value: 'b',
        label: 'Infrastructure',
        hint: 'Servers, serverless functions and public repos',
      },
    ].map((option) => ({ ...option, hintColumn: true }));
    const lines = renderMenu({ options: docs, selectedIndex: 0 }, 60).split('\n').map(stripAnsi);
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => visualWidth(line) <= 60)).toBe(true);
    expect(lines[0]?.indexOf('Anyone')).toBe(lines[1]?.indexOf('Servers'));
    expect(lines[0]).toContain('…');
  });

  it('windows a hint around its focus text instead of cutting the focus off', () => {
    const docs = [
      {
        value: 'a',
        label: 'Printing',
        hint: 'The lab opens every weekday evening and the printer needs paper from you',
        hintColumn: true,
        hintFocus: 'PRINTER',
      },
    ];
    const line = stripAnsi(renderMenu({ options: docs, selectedIndex: 0 }, 60));
    expect(line).toContain('printer');
    expect(visualWidth(line)).toBeLessThanOrEqual(57);
  });

  it('drops a summary column that would be too narrow to read', () => {
    const docs = [
      { value: 'a', label: 'Infrastructure and projects', hint: 'Servers, serverless functions' },
    ].map((option) => ({ ...option, hintColumn: true }));
    const text = renderMenu({ options: docs, selectedIndex: 0 }, 44);
    expect(stripAnsi(text)).not.toContain('Servers');
  });

  it('dims an option marked as dim', () => {
    const level = chalk.level;
    chalk.level = 3;
    const out = renderMenu(
      {
        options: [
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B', dim: true },
        ],
        selectedIndex: 0,
      },
      40,
    );
    chalk.level = level;
    expect(out.split('\n')[1]).toMatch(/\x1b\[2m/);
  });
});

describe('renderMenu width', () => {
  it('ends every option where the rule ends', () => {
    const options = [{ value: 'a', label: 'word '.repeat(20).trim(), hint: 'hint' }];
    const lines = renderMenu({ title: 'word '.repeat(16).trim(), options, selectedIndex: 0 }, 80)
      .split('\n')
      .filter(Boolean);
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines) expect(visualWidth(line)).toBeLessThanOrEqual(77);
  });
});

describe('renderMenuOption arrival', () => {
  const option = { value: 'a', label: 'Alpha' };

  it('starts the cursor one cell left and settles it in place', () => {
    process.env['NBTCA_ICON_MODE'] = 'unicode';
    resetIconCache();
    const settled = stripAnsi(renderMenuOption(option, true)[0] ?? '');
    const early = stripAnsi(renderMenuOption(option, true, undefined, undefined, 0.2)[0] ?? '');
    const late = stripAnsi(renderMenuOption(option, true, undefined, undefined, 0.8)[0] ?? '');
    expect(settled).toBe('   → Alpha');
    expect(early).toBe('  →  Alpha');
    expect(late).toBe(settled);
  });

  it('keeps the label in place while the cursor moves', () => {
    const early = stripAnsi(renderMenuOption(option, true, undefined, undefined, 0)[0] ?? '');
    expect(early.indexOf('Alpha')).toBe(
      stripAnsi(renderMenuOption(option, true)[0] ?? '').indexOf('Alpha'),
    );
  });

  it('draws unselected rows the same at any arrival', () => {
    expect(renderMenuOption(option, false, undefined, undefined, 0)).toEqual(
      renderMenuOption(option, false),
    );
  });
});
