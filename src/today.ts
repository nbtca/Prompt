import { campusClock, todayAgenda, type AgendaItem } from './features/today.js';
import { peekSchedule } from './features/schedule-view.js';
import { peekCalendar } from './features/calendar.js';
import { fmt, t } from './i18n/index.js';
import { padEndV } from './core/text.js';

function line(item: AgendaItem, now: Date): string {
  const trans = t().today;
  const when = item.allDay ? trans.allDay : `${campusClock(item.start)}–${campusClock(item.end)}`;
  const kind = item.kind === 'class' ? trans.class : trans.event;
  const live = !item.allDay && item.start.getTime() <= now.getTime() ? ` ${trans.now}` : '';
  const place = item.location ? `  ${item.location}` : '';
  return `${padEndV(when, 11)} ${kind}  ${item.title}${place}${live}`;
}

function serialize(item: AgendaItem): unknown {
  return {
    kind: item.kind,
    title: item.title,
    location: item.location,
    start: item.start.toISOString(),
    end: item.end.toISOString(),
    allDay: item.allDay,
  };
}

export function runTodayCommand(argv: readonly string[], now = new Date()): number {
  const cli = t().cli;
  const extra = argv.find((arg) => !arg.startsWith('--'));
  if (extra !== undefined) {
    process.stderr.write(fmt(cli.unexpectedArguments, { command: 'today' }) + '\n');
    return 1;
  }
  const unknown = argv.find((flag) => flag !== '--json' && flag !== '--plain');
  if (unknown !== undefined) {
    process.stderr.write(fmt(cli.invalidFlag, { flag: unknown }) + '\n');
    return 1;
  }
  const items = todayAgenda(peekSchedule(), peekCalendar(), now);
  if (argv.includes('--json')) {
    process.stdout.write(JSON.stringify(items.map(serialize)) + '\n');
    return 0;
  }
  if (items.length === 0) {
    process.stdout.write(t().today.empty + '\n');
    return 0;
  }
  process.stdout.write(items.map((item) => line(item, now)).join('\n') + '\n');
  return 0;
}
