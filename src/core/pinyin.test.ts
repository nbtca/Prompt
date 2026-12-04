import { describe, expect, it } from 'vitest';
import { matchesInitials, pinyinInitials } from './pinyin.js';

describe('pinyinInitials', () => {
  it('turns Han characters into their pinyin initials and keeps the rest', () => {
    expect(pinyinInitials('高等数学')).toBe('gdsx');
    expect(pinyinInitials('学习会：CA101')).toBe('xxh：ca101');
    expect(pinyinInitials('财务分析')).toBe('cwfx');
  });

  it('covers every initial letter at its boundary', () => {
    const samples: [string, string][] = [
      ['阿', 'a'],
      ['八', 'b'],
      ['才', 'c'],
      ['大', 'd'],
      ['饿', 'e'],
      ['发', 'f'],
      ['高', 'g'],
      ['好', 'h'],
      ['机', 'j'],
      ['开', 'k'],
      ['来', 'l'],
      ['妈', 'm'],
      ['你', 'n'],
      ['哦', 'o'],
      ['爬', 'p'],
      ['七', 'q'],
      ['人', 'r'],
      ['三', 's'],
      ['他', 't'],
      ['我', 'w'],
      ['西', 'x'],
      ['有', 'y'],
      ['在', 'z'],
    ];
    for (const [char, letter] of samples) expect(pinyinInitials(char)).toBe(letter);
  });
});

describe('matchesInitials', () => {
  it('matches a run of initials anywhere in the text', () => {
    expect(matchesInitials('高等数学（上）', 'gdsx')).toBe(true);
    expect(matchesInitials('高等数学（上）', 'GS')).toBe(false);
    expect(matchesInitials('学习会：设计茶谈', 'sjct')).toBe(true);
  });

  it('ignores single letters, non-letters, and text without Han characters', () => {
    expect(matchesInitials('高等数学', 'g')).toBe(false);
    expect(matchesInitials('高等数学', 'g1')).toBe(false);
    expect(matchesInitials('Git basics', 'gb')).toBe(false);
  });
});
