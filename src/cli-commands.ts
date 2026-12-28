import { fmt, t, type Translations } from './i18n/index.js';

type CliText = Translations['cli'];

interface Command {
  name: string;
  aliases?: readonly string[];
  usage?: string;
  summary: (trans: Translations) => string;
  flags?: readonly string[];
  examples?: readonly string[];
  hidden?: boolean;
}

const FLAGS: readonly [usage: string, summary: keyof CliText][] = [
  ['--version', 'flagVersion'],
  ['--help', 'flagHelp'],
  ['--open', 'flagOpen'],
  ['--subscribe', 'flagSubscribe'],
  ['--json', 'flagJson'],
  ['--heatmap', 'flagHeatmap'],
  ['--today', 'flagToday'],
  ['--week', 'flagWeek'],
  ['--month', 'flagMonth'],
  ['--search=<q>', 'flagSearch'],
  ['--next=<n>', 'flagNext'],
  ['--watch', 'flagWatch'],
  ['--interval=<s>', 'flagInterval'],
  ['--timeout=<ms>', 'flagTimeout'],
  ['--retries=<n>', 'flagRetries'],
  ['--plain', 'flagPlain'],
  ['--no-logo', 'flagNoLogo'],
  ['--one-shot', 'flagOneShot'],
  ['--no-save', 'flagNoSave'],
  ['--term=<year:code>', 'flagTerm'],
  ['--output=<path>', 'flagOutput'],
  ['--week-one=<date>', 'flagWeekOne'],
  ['--shell=<name>', 'flagShell'],
  ['--before=<minutes>', 'flagBefore'],
];

const COMMON_FLAGS = ['--plain', '--help'];
const ROOT_FLAGS = [...COMMON_FLAGS, '--no-logo', '--version'];
const SESSION_FLAGS = ['--one-shot', '--no-save'];

const COMMANDS: readonly Command[] = [
  {
    name: 'events',
    aliases: ['event'],
    summary: (trans) => trans.menu.eventsDesc,
    flags: [
      '--today',
      '--week',
      '--month',
      '--search=',
      '--next=',
      '--heatmap',
      '--json',
      '--subscribe',
      '--open',
    ],
    examples: [
      'nbtca events --week',
      'nbtca events --search=NWDC --next=3',
      'nbtca events --plain | cut -f2',
    ],
  },
  {
    name: 'docs',
    aliases: ['doc'],
    summary: (trans) => trans.menu.docsDesc,
    flags: ['--open'],
  },
  {
    name: 'status',
    summary: (trans) => trans.menu.statusDesc,
    flags: ['--watch', '--interval=', '--timeout=', '--retries=', '--json'],
    examples: ['nbtca status --watch --interval=30'],
  },
  {
    name: 'schedule',
    aliases: ['timetable'],
    usage: '<login|logout|status|terms|export>',
    summary: (trans) => trans.cli.cmdSchedule,
    flags: ['--term=', '--output=', '--week-one=', ...SESSION_FLAGS],
    examples: ['nbtca schedule login', 'nbtca schedule export --output=timetable.ics'],
  },
  {
    name: 'today',
    summary: (trans) => trans.cli.cmdToday,
    flags: ['--json'],
  },
  {
    name: 'remind',
    summary: (trans) => trans.cli.cmdRemind,
    flags: ['--before='],
    examples: ['nbtca remind --before=5'],
  },
  {
    name: 'prompt',
    summary: (trans) => trans.cli.cmdPrompt,
    flags: ['--shell=', '--json'],
    examples: ['nbtca prompt --shell=zsh >> ~/.zshrc'],
  },
  {
    name: 'exams',
    summary: (trans) => trans.records.exams,
    flags: ['--term=', '--output=', '--json', ...SESSION_FLAGS],
    examples: ['nbtca exams --output=exams.ics'],
  },
  {
    name: 'grades',
    summary: (trans) => trans.records.grades,
    flags: ['--term=', '--json', ...SESSION_FLAGS],
  },
  {
    name: 'website',
    aliases: ['web'],
    summary: (trans) => trans.cli.cmdWebsite,
    flags: ['--open'],
  },
  {
    name: 'github',
    aliases: ['gh'],
    summary: (trans) => trans.cli.cmdGithub,
    flags: ['--open'],
  },
  {
    name: 'roadmap',
    aliases: ['board'],
    summary: (trans) => trans.cli.cmdRoadmap,
    flags: ['--open'],
  },
  { name: 'repair', summary: (trans) => trans.cli.cmdRepair, flags: ['--open'] },
  {
    name: 'theme',
    usage: '[icon|color|reset] [value]',
    summary: (trans) => trans.cli.cmdTheme,
    examples: ['nbtca theme icon ascii'],
  },
  {
    name: 'lang',
    aliases: ['language'],
    usage: '<zh|en>',
    summary: (trans) => trans.cli.cmdLang,
  },
  { name: 'update', summary: (trans) => trans.cli.cmdUpdate },
  { name: 'recap', summary: (trans) => trans.cli.cmdRecap },
  { name: 'about', summary: (trans) => trans.about.title, hidden: true },
];

function flagKey(usage: string): string {
  const equals = usage.indexOf('=');
  return equals < 0 ? usage : usage.slice(0, equals + 1);
}

const flagMatches = (flag: string, key: string): boolean =>
  key.endsWith('=') ? flag.startsWith(key) : flag === key;

function findCommand(name: string): Command | undefined {
  return COMMANDS.find((command) => command.name === name || command.aliases?.includes(name));
}

export function isCommand(name: string): boolean {
  return findCommand(name) !== undefined;
}

export function isKnownFlag(flag: string): boolean {
  return FLAGS.some(([usage]) => flagMatches(flag, flagKey(usage)));
}

/** Whether `command` takes `flag`; without a command, whether `nbtca` itself does. */
export function acceptsFlag(command: string | undefined, flag: string): boolean {
  const keys =
    command === undefined ? ROOT_FLAGS : [...COMMON_FLAGS, ...(findCommand(command)?.flags ?? [])];
  return keys.some((key) => flagMatches(flag, key));
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      next.push(Math.min(swap, (row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1));
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/** The command a mistyped name most likely meant, if any is close enough. */
export function suggestCommand(typed: string): string | undefined {
  const names = COMMANDS.flatMap((command) => [command.name, ...(command.aliases ?? [])]);
  const limit = typed.length < 5 ? 1 : 2;
  let best: { name: string; distance: number } | undefined;
  for (const name of names) {
    const distance = editDistance(typed, name);
    if (distance <= limit && distance < (best?.distance ?? Infinity)) best = { name, distance };
  }
  return best?.name;
}

function flagLines(accepts: (usage: string) => boolean): string[] {
  const cli = t().cli;
  return FLAGS.filter(([usage]) => accepts(usage)).map(
    ([usage, summary]) => `  ${usage.padEnd(18)} ${cli[summary]}`,
  );
}

export function helpLines(): string[] {
  const trans = t();
  const cli = trans.cli;
  const commands = COMMANDS.filter((command) => !command.hidden).flatMap((command) => {
    const label = command.usage ? `${command.name} ${command.usage}` : command.name;
    const summary = command.summary(trans);
    return label.length > 14
      ? [`  ${label}`, `${' '.repeat(17)}${summary}`]
      : [`  ${label.padEnd(14)} ${summary}`];
  });
  return [
    cli.usage,
    `  nbtca                          ${cli.interactive}`,
    `  nbtca <command> [flags]         ${cli.runCommand}`,
    '',
    cli.commands,
    ...commands,
    '',
    cli.flags,
    ...flagLines(() => true),
    '',
    cli.commandHelpHint,
  ];
}

/** Help for one command, or undefined when `name` is not a command. */
export function commandHelpLines(name: string): string[] | undefined {
  const command = findCommand(name);
  if (!command) return undefined;
  const trans = t();
  const cli = trans.cli;
  return [
    command.summary(trans),
    '',
    cli.usage,
    `  nbtca ${command.name}${command.usage ? ` ${command.usage}` : ''} [flags]`,
    ...(command.aliases ? ['', fmt(cli.aliases, { names: command.aliases.join(', ') })] : []),
    '',
    cli.flags,
    ...flagLines((usage) => acceptsFlag(command.name, flagKey(usage))),
    ...(command.examples
      ? ['', cli.examples, ...command.examples.map((example) => `  ${example}`)]
      : []),
  ];
}
