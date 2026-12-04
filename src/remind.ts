import { campusClock, todayAgenda, type AgendaItem } from './features/today.js';
import { DEFAULT_LEAD_MINUTES, dueReminders, notificationSequence } from './features/remind.js';
import { peekSchedule } from './features/schedule-view.js';
import { loadCalendarOrCache, peekCalendar } from './features/calendar.js';
import { fmt, t } from './i18n/index.js';
import { campusIsoDate } from '@nbtca/nbtcal/timetable';

function announce(item: AgendaItem, now: Date): void {
  const trans = t().remind;
  const minutes = Math.max(1, Math.round((item.start.getTime() - now.getTime()) / 60_000));
  const what = item.location ? `${item.title} · ${item.location}` : item.title;
  const body = fmt(trans.body, { what, minutes, time: campusClock(item.start) });
  const title = item.kind === 'class' ? trans.classTitle : trans.eventTitle;
  process.stdout.write(`${campusClock(now)}  ${title}  ${body}\n`);
  if (process.stdout.isTTY) process.stdout.write(notificationSequence(title, body) + '\x07');
}

export async function runRemindCommand(argv: readonly string[]): Promise<number> {
  const cli = t().cli;
  const extra = argv.find((arg) => !arg.startsWith('--'));
  if (extra !== undefined) {
    process.stderr.write(fmt(cli.unexpectedArguments, { command: 'remind' }) + '\n');
    return 1;
  }
  const unknown = argv.find((flag) => flag !== '--plain' && !flag.startsWith('--before='));
  if (unknown !== undefined) {
    process.stderr.write(fmt(cli.invalidFlag, { flag: unknown }) + '\n');
    return 1;
  }
  const before = argv.find((flag) => flag.startsWith('--before='))?.slice('--before='.length);
  const lead = before === undefined ? DEFAULT_LEAD_MINUTES : Number(before);
  if (!/^\d+$/.test(before ?? '0') || lead < 1 || lead > 120) {
    process.stderr.write(t().remind.invalidBefore + '\n');
    return 1;
  }

  process.stdout.write(fmt(t().remind.watching, { minutes: lead }) + '\n');
  const announced = new Set<string>();
  let calendar = peekCalendar();
  const fetches = new AbortController();
  let schedule = peekSchedule();
  let agendaDay = '';
  let agenda: AgendaItem[] = [];
  const refresh = (): void => {
    schedule = peekSchedule();
    agendaDay = '';
    void loadCalendarOrCache(fetches.signal)
      .then((loaded) => {
        calendar = loaded.calendar;
        agendaDay = '';
      })
      .catch(() => undefined);
  };
  const check = (): void => {
    const now = new Date();
    const day = campusIsoDate(now);
    if (day !== agendaDay) {
      agenda = todayAgenda(schedule, calendar, now);
      agendaDay = day;
    }
    for (const item of dueReminders(agenda, now, lead, announced)) {
      announce(item, now);
    }
  };
  check();
  refresh();
  await new Promise<void>((resolve) => {
    const timer = setInterval(check, 30_000);
    const feedTimer = setInterval(refresh, 30 * 60_000);
    const stop = (): void => {
      clearInterval(timer);
      clearInterval(feedTimer);
      fetches.abort();
      resolve();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
  return 0;
}
