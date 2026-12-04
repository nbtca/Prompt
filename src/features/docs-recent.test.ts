import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadRecentDocs, rememberRecentDoc } from './docs-recent.js';

let dir: string;
let previous: string | undefined;

beforeEach(() => {
  previous = process.env['XDG_STATE_HOME'];
  dir = mkdtempSync(join(tmpdir(), 'nbtca-recent-'));
  process.env['XDG_STATE_HOME'] = dir;
});

afterEach(() => {
  if (previous === undefined) delete process.env['XDG_STATE_HOME'];
  else process.env['XDG_STATE_HOME'] = previous;
  rmSync(dir, { recursive: true, force: true });
});

describe('recent docs', () => {
  it('keeps the newest five, moving a reopened doc to the front', () => {
    for (let index = 0; index < 6; index += 1) {
      rememberRecentDoc({ path: `guide/${String(index)}.md`, title: `Doc ${String(index)}` });
    }
    rememberRecentDoc({ path: 'guide/3.md', title: 'Doc 3' });
    expect(loadRecentDocs().map((doc) => doc.path)).toEqual([
      'guide/3.md',
      'guide/5.md',
      'guide/4.md',
      'guide/2.md',
      'guide/1.md',
    ]);
  });

  it('reads nothing from a missing or malformed file', () => {
    expect(loadRecentDocs()).toEqual([]);
    mkdirSync(join(dir, 'nbtca'), { recursive: true });
    writeFileSync(join(dir, 'nbtca', 'docs-recent.json'), '[{"path": 1}, "x"]');
    expect(loadRecentDocs()).toEqual([]);
  });
});
