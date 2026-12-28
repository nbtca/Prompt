import { pickIcon } from '../../core/icons.js';
import { padEndV, truncate, visualWidth, wrapAnsiWithIndent } from '../../core/text.js';
import { glyph, space, type } from '../../core/theme.js';
import { t } from '../../i18n/index.js';
import { renderHub } from '../hub.js';
import type { HubShortcut } from '../shortcut-strip.js';

const MAX_TITLE_COLS = 24;
const MIN_HINT_COLS = 12;

/** A section, or a document read lately, on the front page of Docs. */
export interface DocsHubItem {
  value: string;
  label: string;
  recent: boolean;
  /** How many documents a section holds. */
  count?: number;
  summary?: string;
  /** What a section holds, or an empty list while nothing is known. */
  contents: readonly {
    title: string;
    summary: string;
    /** From the file name alone. */ guessed?: boolean;
  }[];
}

export function docsShortcuts(): HubShortcut[] {
  const trans = t().docs;
  return [
    { key: 's', label: trans.searchPrompt },
    { key: 'r', label: trans.refreshCache },
    { key: 'b', label: trans.openBrowser },
  ];
}

const clip = (text: string, width: number): string =>
  truncate(text, Math.max(1, width), pickIcon('…', '...'));

function itemRows(
  items: readonly DocsHubItem[],
  selected: number,
  cols: number,
  beside: boolean,
): string[] {
  const lead = visualWidth(space.indent) + visualWidth(glyph.cursor()) + 1;
  const names = items.map((item) =>
    item.recent ? `${pickIcon('↺', '>')} ${item.label}` : item.label,
  );
  const nameW = Math.min(
    Math.max(...names.map(visualWidth)),
    beside ? MAX_TITLE_COLS : Math.max(MAX_TITLE_COLS, Math.floor(cols / 3)),
    Math.max(1, cols - lead),
  );
  const counts = items.map((item) => (item.count === undefined ? '' : String(item.count)));
  const countW = Math.max(...counts.map(visualWidth));
  const firstRecent = items.findIndex((item) => item.recent);
  return items.map((item, index) => {
    const lit = index === selected;
    const mark = lit ? type.active(glyph.cursor()) : ' '.repeat(visualWidth(glyph.cursor()));
    const name = padEndV(clip(names[index] ?? '', nameW), nameW);
    const styled = (lit ? type.active : type.body)(name);
    const count = `  ${type.hint((counts[index] ?? '').padStart(countW))}`;
    const line = `${space.indent}${mark} ${styled}`;
    const room = cols - visualWidth(line);
    const known = item.contents
      .filter(({ guessed }) => guessed !== true)
      .map(({ title }) => title)
      .join(` ${glyph.sep()} `);
    const hint = item.recent ? (index === firstRecent ? t().docs.recent : '') : known;
    const hintRoom = room - visualWidth(count) - 3;
    const withHint = !beside && hint !== '' && hintRoom >= MIN_HINT_COLS;
    if (item.recent && withHint) return `${line}   ${type.muted(clip(hint, room - 3))}`;
    if (visualWidth(count) > room) return line.trimEnd();
    return `${line}${count}${withHint ? `   ${type.muted(clip(hint, hintRoom))}` : ''}`.trimEnd();
  });
}

function itemPreview(item: DocsHubItem, width: number): string[] {
  const heading = wrapAnsiWithIndent(type.heading(item.label), width, '');
  if (item.recent) {
    const summary = item.summary ? wrapAnsiWithIndent(type.body(item.summary), width, '') : [];
    return [
      ...heading,
      type.hint(t().docs.recent),
      ...(summary.length > 0 ? ['', ...summary] : []),
    ];
  }
  const titleW = Math.min(
    MAX_TITLE_COLS,
    Math.max(0, ...item.contents.map(({ title }) => visualWidth(title))),
  );
  const rows = item.contents.map(({ title, summary, guessed }) => {
    const room = width - titleW - 2;
    if (!summary || room < MIN_HINT_COLS)
      return (guessed ? type.muted : type.body)(clip(title, width));
    return `${type.body(padEndV(clip(title, titleW), titleW))}  ${type.muted(clip(summary, room))}`;
  });
  return [...heading, '', ...rows];
}

/** Lists the sections with what each one holds; a wide window lists the selected one in full. */
export function renderDocsHub(
  hub: { items: readonly DocsHubItem[]; selected: number; notice: readonly string[] },
  bodyRows: number,
  terminalCols: number,
): string[] {
  const { items, selected, notice } = hub;
  const item = items[selected];
  return renderHub(
    {
      notice,
      count: items.length,
      selected,
      rows: (cols, beside) => itemRows(items, selected, cols, beside),
      preview: (width) => (item ? itemPreview(item, width) : []),
      empty: () => [],
      shortcuts: docsShortcuts(),
    },
    bodyRows,
    terminalCols,
  );
}
