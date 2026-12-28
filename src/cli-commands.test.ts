import { beforeAll, describe, expect, it } from 'vitest';
import { acceptsFlag, commandHelpLines, helpLines, suggestCommand } from './cli-commands.js';
import { setLanguage } from './i18n/index.js';

beforeAll(() => {
  setLanguage('en');
});

describe('suggestCommand', () => {
  it.each([
    ['evnts', 'events'],
    ['staus', 'status'],
    ['tody', 'today'],
    ['timetabel', 'timetable'],
  ])('reads %s as %s', (typed, expected) => {
    expect(suggestCommand(typed)).toBe(expected);
  });

  it.each(['xyzzy', 'a', 'calendar'])('has no guess for %s', (typed) => {
    expect(suggestCommand(typed)).toBeUndefined();
  });
});

describe('acceptsFlag', () => {
  it('takes a value flag only with its value', () => {
    expect(acceptsFlag('events', '--next=3')).toBe(true);
    expect(acceptsFlag('events', '--next')).toBe(false);
  });

  it('applies the flags of a command to its aliases', () => {
    expect(acceptsFlag('timetable', '--week-one=2026-09-07')).toBe(true);
  });

  it('keeps the flags of one command out of another', () => {
    expect(acceptsFlag('status', '--heatmap')).toBe(false);
    expect(acceptsFlag(undefined, '--json')).toBe(false);
  });
});

describe('help', () => {
  it('shows only the flags the command takes', () => {
    const help = commandHelpLines('events')?.join('\n');
    expect(help).toContain('nbtca events [flags]');
    expect(help).toContain('--search=<q>');
    expect(help).not.toContain('--shell=<name>');
  });

  it('has no page for an unknown command', () => {
    expect(commandHelpLines('evnts')).toBeUndefined();
  });

  it('leaves the hidden about command out of the list', () => {
    expect(helpLines().join('\n')).not.toMatch(/^ {2}about/m);
  });
});
