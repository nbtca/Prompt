import { numeralLines } from '../../art/numerals.js';
import { FILM_MS, filmScale, recapFilm } from '../../art/recap-film.js';
import { pictureMode, renderBitmap } from '../../core/pixel-art.js';
import { useUnicodeIcons } from '../../core/icons.js';
import { visualWidth, wrapAnsiWithIndent } from '../../core/text.js';
import { bodyEdge, glyph, space, type } from '../../core/theme.js';
import { fmt, getCurrentLanguage, t } from '../../i18n/index.js';
import type { TermRecap } from '../../features/term-recap.js';

const COUNT_UP_MS = 700;
const FILM_HOURS = 2;

export interface RecapCard {
  lead: string;
  value?: number;
  unit?: string;
  detail?: string;
}

function dayLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(
    getCurrentLanguage() === 'zh' ? 'zh-CN' : 'en-US',
    { month: 'long', day: 'numeric', timeZone: 'UTC' },
  );
}

/** The page title for a recap: the term or the calendar year it covers, and whether it is still running. */
export function recapTitle(recap: TermRecap): string {
  const trans = t().recap;
  if (!recap.year) return recap.finished ? trans.title : trans.titleSoFar;
  return fmt(recap.finished ? trans.yearTitle : trans.yearTitleSoFar, { year: recap.year.year });
}

export function recapCards(recap: TermRecap): RecapCard[] {
  const trans = t().recap;
  const year = recap.year;
  const classesLead = year
    ? recap.finished
      ? trans.yearClassesLead
      : trans.yearClassesLeadSoFar
    : recap.finished
      ? trans.classesLead
      : trans.classesLeadSoFar;
  const cards: RecapCard[] = [
    {
      lead: classesLead,
      value: recap.classes,
      unit: trans.classesUnit,
      detail: fmt(year ? trans.yearClassesDetail : trans.classesDetail, {
        hours: recap.hours,
        courses: recap.courses,
        weeks: recap.weeks,
        ...(year ? { terms: year.terms } : {}),
      }),
    },
    {
      lead: trans.earlyLead,
      value: recap.earlyClasses,
      unit: trans.earlyUnit,
      detail:
        recap.earlyClasses > 0 ? trans.earlyDetail : year ? trans.yearEarlyNone : trans.earlyNone,
    },
  ];
  if (recap.busiestDay) {
    cards.push({
      lead: fmt(trans.busiestLead, { date: dayLabel(recap.busiestDay.date) }),
      value: recap.busiestDay.classes,
      unit: trans.classesUnit,
      detail: fmt(trans.busiestDetail, recap.busiestDay),
    });
  }
  if (recap.topCourse) {
    const films = Math.floor(recap.topCourse.hours / FILM_HOURS);
    cards.push({
      lead: fmt(trans.topLead, { course: recap.topCourse.name }),
      value: Math.round(recap.topCourse.hours),
      unit: trans.hoursUnit,
      ...(films > 0 ? { detail: fmt(trans.topDetail, { films }) } : {}),
    });
  }
  if (recap.favoriteRoom) {
    cards.push({
      lead: fmt(trans.roomLead, { room: recap.favoriteRoom.name }),
      value: recap.favoriteRoom.visits,
      unit: trans.roomUnit,
      detail: trans.roomDetail,
    });
  }
  if (recap.events) {
    cards.push({
      lead: trans.eventsLead,
      value: recap.events,
      unit: trans.eventsUnit,
      detail: trans.eventsDetail,
    });
  }
  const outro = year
    ? recap.finished
      ? trans.yearOutro
      : trans.yearOutroSoFar
    : recap.finished
      ? trans.outro
      : trans.outroSoFar;
  cards.push({
    lead: outro,
    ...(year?.complete === false ? { detail: trans.yearPartial } : {}),
  });
  return cards;
}

const easeOut = (x: number) => 1 - (1 - x) ** 3;

function numberLines(value: number, unit: string, cols: number): string[] {
  const big = numeralLines(String(value), useUnicodeIcons());
  const tail = `  ${type.body(unit)}`;
  const fits = visualWidth(space.indent) + (big[0] ? visualWidth(big[0]) : 0) + visualWidth(tail);
  if (fits > bodyEdge(cols)) return [`${space.indent}${type.active(String(value))}${tail}`];
  return big.map((line, row) => `${space.indent}${type.active(line)}${row === 1 ? tail : ''}`);
}

const FILM_MAX_ROWS = 9;
const FILM_MIN_ROWS = 4;
// Rows the card keeps for its heading, lead, detail and page dots around the picture.
const CARD_CHROME_ROWS = 9;

function filmRows(value: number, cols: number, bodyRows: number): number {
  if (pictureMode() === 'tone') return 0;
  const rows = Math.min(FILM_MAX_ROWS, Math.floor(bodyRows) - CARD_CHROME_ROWS);
  const width = bodyEdge(cols) - visualWidth(space.indent);
  return rows >= FILM_MIN_ROWS && filmScale(String(value), width, rows) >= 2 ? rows : 0;
}

/** How long a card keeps animating, whether it draws the film or counts up. */
export const CARD_MOTION_MS = Math.max(FILM_MS, COUNT_UP_MS);

export function renderRecapCard(
  cards: readonly RecapCard[],
  index: number,
  heading: string,
  elapsedMs: number,
  cols: number,
  bodyRows = 0,
): string[] {
  const card = cards[index];
  if (!card) return [];
  const wrap = (text: string, style: (s: string) => string) =>
    wrapAnsiWithIndent(style(text), cols, space.indent);
  const lines = [...wrap(heading, type.heading), '', ...wrap(card.lead, type.body), ''];
  const film = card.value === undefined ? 0 : filmRows(card.value, cols, bodyRows);
  if (card.value !== undefined && film > 0) {
    const width = bodyEdge(cols) - visualWidth(space.indent);
    const frame = renderBitmap(recapFilm(String(card.value), width, film, elapsedMs), undefined, 1);
    lines.push(
      ...frame.map((line) => `${space.indent}${line}`),
      ...wrap(card.unit ?? '', type.body),
      '',
    );
  } else if (card.value !== undefined) {
    const shown = Math.round(card.value * easeOut(Math.min(1, elapsedMs / COUNT_UP_MS)));
    lines.push(...numberLines(shown, card.unit ?? '', cols), '');
  }
  if (card.detail) lines.push(...wrap(card.detail, type.hint), '');
  const empty = useUnicodeIcons() ? '○' : '.';
  const dots = cards.map((_, i) => (i === index ? glyph.dot() : empty)).join(' ');
  lines.push(`${space.indent}${type.hint(dots)}`);
  return lines;
}
