import { pickIcon } from '../core/icons.js';
import { padEndV, visualWidth, wrapAnsiWithIndent } from '../core/text.js';
import { bodyWidth, glyph, space, type } from '../core/theme.js';
import { fmt, t } from '../i18n/index.js';
import { renderShortcutLines, type HubShortcut } from './shortcut-strip.js';

export const SPLIT_MIN_COLS = 100;
const PANE_GAP = 3;
/** What the bar between the panes takes, with its gaps. */
export const PANE_DIVIDER = PANE_GAP * 2 + 1;
const PREVIEW_ROWS = 14;
/** Rows left under the panes in a tall window for the page's picture. */
const PICTURE_ROWS = 12;

export interface Hub {
  notice: readonly string[];
  heading?: string;
  count: number;
  selected: number;
  /** One line per item within `cols`; `beside` leaves out what the preview shows. */
  rows(cols: number, beside: boolean): string[];
  /** The selected item in full, without an indent; what does not fit in `height` is cut. */
  preview(width: number): string[];
  /** What stands in for the list when it is empty. */
  empty(rows: number): string[];
  shortcuts: readonly HubShortcut[];
}

/** The rows around the cursor that fit, with a last line counting the ones above and below. */
function windowed(rows: readonly string[], selected: number, height: number): string[] {
  if (rows.length <= height) return [...rows];
  const visible = Math.max(1, height - 1);
  const start = Math.max(0, Math.min(selected - Math.floor(visible / 2), rows.length - visible));
  const shown = rows.slice(start, start + visible);
  if (height < 2) return shown;
  const trans = t().common;
  const below = rows.length - start - visible;
  const counts = [
    ...(start > 0 ? [fmt(trans.moreAbove, { count: start })] : []),
    ...(below > 0 ? [fmt(trans.moreBelow, { count: below })] : []),
  ];
  const lead = space.indent + ' '.repeat(visualWidth(glyph.cursor()) + 1);
  return [...shown, lead + type.hint(counts.join(`  ${glyph.sep()}  `))];
}

function cut(lines: readonly string[], height: number): string[] {
  if (lines.length <= height) return [...lines];
  const more = `${pickIcon('…', '...')}  ${glyph.enter()} ${t().menu.hintOpen}`;
  return [...lines.slice(0, Math.max(0, height - 1)), type.hint(more)];
}

/** The list with the preview beside it, `height` rows over the full width. */
export function besidePanes(
  list: readonly string[],
  listWidth: number,
  preview: (width: number) => string[],
  height: number,
  cols: number,
): string[] {
  const bar = type.muted(glyph.bar());
  const gap = ' '.repeat(PANE_GAP);
  const beside = cut(preview(cols - listWidth - PANE_DIVIDER), height);
  // Padded to the full width, so the page's picture never lands inside the preview.
  return Array.from({ length: height }, (_, index) =>
    padEndV(
      `${padEndV(list[index] ?? '', listWidth)}${gap}${bar}${gap}${beside[index] ?? ''}`,
      cols,
    ),
  );
}

/**
 * A tab's front page: a list with the page's actions under it, and in a wide window a preview of
 * the selected item beside it. The height does not depend on the selection.
 */
export function renderHub(hub: Hub, bodyRows: number, terminalCols: number): string[] {
  const cols = bodyWidth(terminalCols);
  const { notice, count, selected, shortcuts } = hub;
  const room = Number.isFinite(bodyRows) ? Math.max(1, Math.floor(bodyRows)) : 100;
  const heading =
    hub.heading === undefined || count === 0
      ? []
      : [...wrapAnsiWithIndent(type.heading(hub.heading), terminalCols, space.indent), ''];
  const full = renderShortcutLines(shortcuts, terminalCols);
  const compact = renderShortcutLines(shortcuts, terminalCols, true);
  const least = Math.min(3, Math.max(1, count));
  // The list keeps at least three rows; the heading, then the labels of the actions give way.
  const layouts = [
    { top: [...notice, ...heading], strip: ['', ...full] },
    { top: [...notice, ...heading], strip: ['', ...compact] },
    { top: [...notice], strip: ['', ...compact] },
    { top: [...notice], strip: [] },
    { top: [], strip: compact },
    { top: [], strip: [] },
  ];
  const { top, strip } = layouts.find(
    (layout) => layout.top.length + layout.strip.length + least <= room,
  ) ?? { top: [], strip: [] };
  const free = Math.max(1, room - top.length - strip.length);

  if (count === 0) return [...top, ...hub.empty(free), ...strip];
  if (terminalCols < SPLIT_MIN_COLS) {
    return [...top, ...windowed(hub.rows(cols, false), selected, free), ...strip];
  }

  const listed = hub.rows(Math.floor(cols / 2), true);
  const height = Math.min(
    free,
    Math.max(PREVIEW_ROWS, Math.min(listed.length, free - PICTURE_ROWS)),
  );
  const list = windowed(listed, selected, height);
  const listWidth = Math.max(...listed.map(visualWidth), ...list.map(visualWidth));
  const panes = besidePanes(list, listWidth, (width) => hub.preview(width), height, cols);
  return [...top, ...panes, ...strip];
}
