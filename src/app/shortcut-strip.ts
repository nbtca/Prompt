import { c, space, type } from '../core/theme.js';
import { visualWidth } from '../core/text.js';
import { lineBudget } from '../features/schedule-render.js';

export interface HubShortcut {
  key: string;
  label: string;
  showKey?: boolean;
  warn?: boolean;
}

/** Page actions as `[key] label`, wrapped to the page width; compact mode keeps the keys alone. */
export function renderShortcutLines(
  shortcuts: readonly HubShortcut[],
  cols: number,
  compact = false,
): string[] {
  const available = Math.max(1, lineBudget(cols) - visualWidth(space.indent));
  const parts = shortcuts.map((shortcut) => {
    const text = compact
      ? shortcut.showKey === false
        ? `[${shortcut.key}] ${shortcut.label}`
        : `[${shortcut.key}]`
      : shortcut.showKey === false
        ? `[${shortcut.label}]`
        : `[${shortcut.key}] ${shortcut.label}`;
    return shortcut.warn ? c.warn(text) : type.hint(text);
  });
  const lines: string[] = [];
  let current = '';
  for (const part of parts) {
    const next = current ? `${current}  ${part}` : part;
    if (current && visualWidth(next) > available) {
      lines.push(`${space.indent}${current}`);
      current = part;
    } else {
      current = next;
    }
  }
  if (current) lines.push(`${space.indent}${current}`);
  return lines;
}
