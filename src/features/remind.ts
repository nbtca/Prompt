import type { AgendaItem } from './today.js';

export const DEFAULT_LEAD_MINUTES = 10;

const key = (item: AgendaItem): string => `${item.kind}|${item.title}|${item.start.getTime()}`;

export function dueReminders(
  items: readonly AgendaItem[],
  now: Date,
  leadMinutes: number,
  announced: Set<string>,
): AgendaItem[] {
  const horizon = now.getTime() + leadMinutes * 60_000;
  const due: AgendaItem[] = [];
  for (const item of items) {
    const start = item.start.getTime();
    if (item.allDay || start <= now.getTime() || start > horizon) continue;
    const id = key(item);
    if (announced.has(id)) continue;
    announced.add(id);
    due.push(item);
  }
  return due;
}

// tmux drops the wrapped sequence unless `allow-passthrough` is on.
export function notificationSequence(
  title: string,
  body: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const clean = (s: string): string => s.replace(/[\x00-\x1f\x7f;]/g, ' ').trim();
  const vte = Boolean(env['VTE_VERSION']) || (env['TERM'] ?? '').startsWith('foot');
  // ConEmu reads "OSC 9 ; 4" and "OSC 9 ; 9" as sub-commands, so the payload starts with the title.
  const osc = vte
    ? `\x1b]777;notify;${clean(title)};${clean(body)}\x07`
    : `\x1b]9;${clean(title)}: ${clean(body)}\x07`;
  if (!env['TMUX']) return osc;
  return `\x1bPtmux;${osc.replaceAll('\x1b', '\x1b\x1b')}\x1b\\`;
}
