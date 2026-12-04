// The first character of each initial's range in ICU's pinyin collation. A polyphonic character
// sorts by one reading only, so it matches only that reading's initial.
const BOUNDARIES: readonly (readonly [string, string])[] = [
  ['a', '阿'],
  ['b', '八'],
  ['c', '嚓'],
  ['d', '哒'],
  ['e', '妸'],
  ['f', '发'],
  ['g', '旮'],
  ['h', '哈'],
  ['j', '丌'],
  ['k', '咔'],
  ['l', '垃'],
  ['m', '妈'],
  ['n', '拿'],
  ['o', '噢'],
  ['p', '妑'],
  ['q', '七'],
  ['r', '呥'],
  ['s', '仨'],
  ['t', '他'],
  ['w', '屲'],
  ['x', '夕'],
  ['y', '丫'],
  ['z', '帀'],
];

const HAN = /\p{Script=Han}/u;
let collator: Intl.Collator | undefined;
const cache = new Map<string, string>();

function initialOf(char: string): string {
  const known = cache.get(char);
  if (known !== undefined) return known;
  collator ??= new Intl.Collator('zh-Hans-CN-u-co-pinyin');
  let initial = '';
  for (const [letter, first] of BOUNDARIES)
    if (collator.compare(char, first) >= 0) initial = letter;
  cache.set(char, initial);
  return initial;
}

export function pinyinInitials(text: string): string {
  let out = '';
  for (const char of text) out += HAN.test(char) ? initialOf(char) : char.toLowerCase();
  return out;
}

export function matchesInitials(text: string, query: string): boolean {
  const q = query.toLowerCase();
  if (!/^[a-z]{2,}$/.test(q) || !HAN.test(text)) return false;
  return pinyinInitials(text).replace(/\s+/g, '').includes(q);
}
