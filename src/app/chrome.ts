import { c, type, space, glyph, brandMark, bodyEdge, bodyWidth } from '../core/theme.js';
import { pickIcon } from '../core/icons.js';
import { fmt, getCurrentLanguage, t } from '../i18n/index.js';
import type { ViewId } from './keys.js';
import type { ViewStatus } from './view.js';
import { spinnerFrame } from '../core/components/spinner.js';
import { clipAnsiToVisualWidth, stripAnsi, visualWidth, wrapAnsiWithIndent } from '../core/text.js';

export const HEADER_LINES = 3;
export const FOOTER_LINES = 2;

export interface ChromeLayout {
  headerLines: 0 | 1 | 2 | 3;
  footerLines: 0 | 1 | 2;
}

export function resolveChromeLayout(rows: number): ChromeLayout {
  const height = Math.max(0, Math.floor(rows));
  if (height >= 11) return { headerLines: 3, footerLines: 2 };
  if (height >= 9) return { headerLines: 3, footerLines: 1 };
  if (height >= 7) return { headerLines: 2, footerLines: 1 };
  if (height >= 4) return { headerLines: 1, footerLines: 1 };
  if (height >= 2) return { headerLines: 1, footerLines: 0 };
  return { headerLines: 0, footerLines: 0 };
}

function renderRule(cols: number, glow?: { from: number; to: number }): string {
  const width = Number.isFinite(cols) ? Math.max(1, Math.floor(cols)) : 80;
  const indent = visualWidth(space.indent) < width ? space.indent : '';
  const ruleWidth = Math.max(1, bodyEdge(width) - visualWidth(indent));
  const rule = glyph.rule();
  const start = glow ? Math.max(0, glow.from - visualWidth(indent)) : ruleWidth;
  const end = glow ? Math.min(ruleWidth, glow.to - visualWidth(indent)) : ruleWidth;
  if (start >= end) return indent + c.rule(rule.repeat(ruleWidth));
  return (
    indent +
    c.rule(rule.repeat(start)) +
    c.brand(rule.repeat(end - start)) +
    c.rule(rule.repeat(ruleWidth - end))
  );
}

function activeSpan(tabs: string): { from: number; to: number } | undefined {
  const plain = stripAnsi(tabs);
  const open = plain.indexOf('[');
  const close = plain.indexOf(']', open);
  if (open < 0 || close < 0) return undefined;
  return { from: visualWidth(plain.slice(0, open)), to: visualWidth(plain.slice(0, close + 1)) };
}

function renderTabs(views: { id: ViewId; title: string }[], active: ViewId, cols: number): string {
  const dot = glyph.sep();
  const full =
    space.indent +
    views
      .map((view) =>
        view.id === active ? type.active(`[${view.title}]`) : type.hint(` ${view.title} `),
      )
      .join(`  ${dot}  `);
  if (visualWidth(full) <= cols) return full;

  const compact =
    space.indent +
    views
      .map((view, index) =>
        view.id === active
          ? type.active(`[${index + 1} ${view.title}]`)
          : type.hint(String(index + 1)),
      )
      .join(` ${dot} `);
  if (visualWidth(compact) <= cols) return compact;

  const numeric =
    space.indent +
    views
      .map((view, index) =>
        view.id === active ? type.active(`[${index + 1}]`) : type.hint(String(index + 1)),
      )
      .join(' ');
  if (visualWidth(numeric) <= cols) return numeric;

  const activeIndex = views.findIndex((view) => view.id === active);
  const activeView = views[activeIndex];
  if (!activeView) return '';
  const activeWithTitle = `${space.indent}${type.active(`[${activeIndex + 1} ${activeView.title}]`)}`;
  if (visualWidth(activeWithTitle) <= cols) return activeWithTitle;
  const activeNumber = `${space.indent}${type.active(`[${activeIndex + 1}]`)}`;
  if (visualWidth(activeNumber) <= cols) return activeNumber;
  return type.active(String(activeIndex + 1));
}

export function renderContextPath(segments: readonly string[], cols: number): string {
  const chevron = pickIcon('›', '>');
  const ellipsis = pickIcon('…', '...');
  const width = bodyWidth(cols);
  for (let start = 0; start < segments.length; start += 1) {
    const shown = segments.slice(start);
    const last = shown.length - 1;
    const plain = [...(start > 0 ? [ellipsis] : []), ...shown].join(` ${chevron} `);
    if (visualWidth(space.indent + plain) > width) continue;
    const styled = shown
      .map((segment, index) => (index === last ? type.label(segment) : type.hint(segment)))
      .join(type.hint(` ${chevron} `));
    return space.indent + (start > 0 ? type.hint(`${ellipsis} ${chevron} `) : '') + styled;
  }
  const leaf = segments[segments.length - 1] ?? '';
  const indent = visualWidth(space.indent) < width ? space.indent : '';
  const room = Math.max(1, width - visualWidth(indent));
  return indent + type.label(clipAnsiToVisualWidth(leaf, room));
}

export function renderHeader(
  views: { id: ViewId; title: string }[],
  active: ViewId,
  cols: number,
  lineCount: ChromeLayout['headerLines'] = HEADER_LINES,
  contextPath?: readonly string[],
  glowing = false,
  badge?: string,
): string[] {
  if (lineCount === 0) return [];
  const mark = brandMark('nbtca');
  const left =
    contextPath && contextPath.length > 0
      ? renderContextPath(contextPath, cols)
      : `${visualWidth(space.indent + mark) <= cols ? space.indent : ''}${mark}`;
  const gap = badge === undefined ? -1 : bodyEdge(cols) - visualWidth(left) - visualWidth(badge);
  const brand = badge !== undefined && gap >= 2 ? left + ' '.repeat(gap) + badge : left;
  const tabs = renderTabs(views, active, cols);
  const rule = renderRule(cols, glowing ? activeSpan(tabs) : undefined);
  if (lineCount === 1) return [tabs];
  if (lineCount === 2) return [brand, tabs];
  return [brand, tabs, rule];
}

const AGE_STEPS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ['minute', 60_000],
  ['hour', 3_600_000],
  ['day', 86_400_000],
];

export function dataAge(checkedAt: Date, now = new Date()): string {
  const elapsed = Math.max(0, now.getTime() - checkedAt.getTime());
  const format = new Intl.RelativeTimeFormat(getCurrentLanguage() === 'zh' ? 'zh-CN' : 'en', {
    numeric: 'auto',
  });
  if (elapsed < 60_000) return t().common.justNow;
  let [unit, size] = AGE_STEPS[0] ?? ['minute', 60_000];
  for (const step of AGE_STEPS) if (elapsed >= step[1]) [unit, size] = step;
  return format.format(-Math.floor(elapsed / size), unit);
}

/** A few words on the page's data for the right end of the footer, styled by how much it matters. */
export function statusText(status: ViewStatus | undefined, now = new Date()): string | undefined {
  if (!status) return undefined;
  const trans = t().common;
  if (status.kind === 'loading')
    return type.muted(`${spinnerFrame(now.getTime())} ${trans.syncing}`);
  if (status.kind === 'offline') {
    const age = status.since ? ` ${glyph.sep()} ${dataAge(status.since, now)}` : '';
    return c.warn(`${pickIcon('●', '*')} ${trans.offlineShort}${age}`);
  }
  return type.muted(
    `${pickIcon('●', '*')} ${fmt(trans.updatedAt, { age: dataAge(status.at, now) })}`,
  );
}

export function offlineNotice(cols: number, checkedAt?: Date, now = new Date()): string[] {
  const trans = t().common;
  const text = checkedAt
    ? fmt(trans.offlineSince, { age: dataAge(checkedAt, now) })
    : trans.offline;
  const notice = `${c.warn(pickIcon('⚠', '!'))} ${text}`;
  return [...wrapAnsiWithIndent(notice, cols, space.indent), ''];
}

export function fitFooterHint(cols: number, ...candidates: string[]): string {
  return (
    candidates.find((candidate) => visualWidth(space.indent + candidate) <= bodyEdge(cols)) ??
    candidates[candidates.length - 1] ??
    ''
  );
}

export function captureFooterHint(cols = Number.POSITIVE_INFINITY): string {
  const trans = t();
  const dot = glyph.sep();
  return fitFooterHint(
    cols,
    `${glyph.enter()} ${trans.menu.hintConfirm} ${dot} Esc ${trans.menu.hintBack} ${dot} Ctrl+C ${trans.menu.hintQuit}`,
    `${glyph.enter()} Esc Ctrl+C`,
    'Ctrl+C Esc',
    'Ctrl+C',
  );
}

export function digitTabHint(tabCount: number): string {
  const dot = glyph.sep();
  return tabCount > 1 ? `1-${tabCount} / Tab ${t().menu.hintTabs} ${dot} ` : '';
}

export function passiveFooterHint(
  tabCount: number,
  cols = Number.POSITIVE_INFINITY,
  canGoBack = true,
  canScroll = false,
  /** A page action that matters more than the generic keys, such as Home's login. */
  action?: string,
): string {
  const trans = t();
  const dot = glyph.sep();
  const compactTabs = tabCount > 1 ? `1-${tabCount}/Tab ${dot} ` : '';
  const back = canGoBack ? `Esc ${trans.menu.hintBack} ${dot} ` : '';
  const backKey = canGoBack ? `Esc ${dot} ` : '';
  if (action !== undefined) {
    const full = passiveFooterHint(tabCount, Number.POSITIVE_INFINITY, canGoBack, canScroll);
    return fitFooterHint(
      cols,
      `${action} ${dot} ${full}`,
      `${action} ${dot} ${compactTabs}${backKey}q ${dot} ?`,
      `${action} ${dot} q`,
      passiveFooterHint(tabCount, cols, canGoBack, canScroll),
    );
  }
  if (canScroll) {
    const move = glyph.updown();
    return fitFooterHint(
      cols,
      `${digitTabHint(tabCount)}${move} ${trans.help.scroll} ${dot} ${back}q ${trans.menu.hintQuit} ${dot} ${trans.help.hint}`,
      `${compactTabs}${move} ${dot} ${backKey}q ${dot} ?`,
      `${move} ${dot} ${backKey}q`,
      `${move} q`,
      'q',
    );
  }
  return fitFooterHint(
    cols,
    `${digitTabHint(tabCount)}${back}q ${trans.menu.hintQuit} ${dot} ${trans.help.hint}`,
    `${digitTabHint(tabCount)}${back}q ${trans.menu.hintQuit}`,
    `${compactTabs}${backKey}q ${dot} ?`,
    `${backKey}q ${dot} ?`,
    `${backKey}q`,
    'q',
  );
}

function interactiveFooterHint(tabCount: number, cols: number): string {
  const trans = t();
  const dot = glyph.sep();
  const compactTabs = tabCount > 1 ? `1-${tabCount}/Tab ${dot} ` : '';
  const move = `${glyph.updown()} ${trans.menu.hintMove} ${dot} ${glyph.enter()} ${trans.menu.hintOpen}`;
  const quit = `q ${trans.menu.hintQuit}`;
  const local = `${move} ${dot} Esc ${trans.menu.hintBack} ${dot} ${quit}`;
  const keys = `${glyph.updown()} ${glyph.enter()} Esc q`;
  return fitFooterHint(
    cols,
    `${digitTabHint(tabCount)}${local} ${dot} ${trans.help.hint}`,
    `${digitTabHint(tabCount)}${local}`,
    `${compactTabs}${local}`,
    local,
    `${move} ${dot} Esc ${dot} ${quit}`,
    `${compactTabs}${keys}`,
    keys,
    `Esc ${dot} q`,
    'q',
  );
}

export function renderFooter(
  _active: ViewId,
  cols: number,
  tabCount: number,
  overrideHint?: string,
  lineCount: ChromeLayout['footerLines'] = FOOTER_LINES,
  position?: string,
): string[] {
  if (lineCount === 0) return [];
  const rule = renderRule(cols);
  const hintText = overrideHint ?? interactiveFooterHint(tabCount, cols);
  const indent = visualWidth(space.indent + hintText) <= cols ? space.indent : '';
  const hint = indent + type.hint(hintText);
  return lineCount === 1
    ? [withPosition(hint, hintText, indent, position, cols)]
    : [rule, withPosition(hint, hintText, indent, position, cols)];
}

function withPosition(
  hint: string,
  hintText: string,
  indent: string,
  position: string | undefined,
  cols: number,
): string {
  if (position === undefined) return hint;
  const edge = bodyEdge(cols);
  const gap = edge - visualWidth(indent + hintText) - visualWidth(position);
  if (gap < 2) return hint;
  const styled = position.includes('\x1b') ? position : type.hint(position);
  return hint + ' '.repeat(gap) + styled + ' '.repeat(cols - edge);
}
