import { pickIcon } from '../core/icons.js';
import { padEndV, truncate, visualWidth } from '../core/text.js';
import { space, type } from '../core/theme.js';

const MIN_TITLE_COLS = 12;

export interface AgendaRow {
  mark: string;
  when: string;
  title: string;
  place: string;
  note: string;
  style: (value: string) => string;
}

/** Agenda rows with shared columns; the place, then the note, gives way when the width runs out. */
export function agendaRows(rows: readonly AgendaRow[], cols: number): string[] {
  const column = (values: readonly string[]) => Math.max(0, ...values.map(visualWidth));
  const whenW = column(rows.map((row) => row.when));
  const titleW = column(rows.map((row) => row.title));
  const placeW = column(rows.map((row) => row.place));
  return rows.map((row) => {
    const head = `${space.indent}${row.mark} ${type.hint(padEndV(row.when, whenW))}  `;
    const place = placeW > 0 ? `   ${type.muted(padEndV(row.place, placeW))}` : '';
    const note = row.note ? `   ${row.note}` : '';
    const tail = [place + note, note, ''].find(
      (candidate) =>
        visualWidth(head) + Math.min(titleW, MIN_TITLE_COLS) + visualWidth(candidate) <= cols,
    );
    const room = Math.max(1, cols - visualWidth(head) - visualWidth(tail ?? ''));
    const title = truncate(row.title, room, pickIcon('…', '...'));
    const line = `${head}${row.style(tail ? padEndV(title, Math.min(titleW, room)) : title)}${tail ?? ''}`;
    return line.trimEnd();
  });
}
