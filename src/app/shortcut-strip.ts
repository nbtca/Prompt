import { c, space, type } from '../core/theme.js';
import { visualWidth } from '../core/text.js';
import { lineBudget } from '../features/schedule-render.js';

export interface HubShortcut {
  key: string;
  label: string;
  warn?: boolean;
}

/** Page actions as `[key] label`, wrapped to the page width. Compact mode, or a label wider than the page, leaves the key alone. */
export function renderShortcutLines(
  shortcuts: readonly HubShortcut[],
  cols: number,
  compact = false,
): string[] {
  const available = Math.max(1, lineBudget(cols) - visualWidth(space.indent));
  const parts = shortcuts.map((shortcut) => {
    const key = `[${shortcut.key}]`;
    const labelled = `${key} ${shortcut.label}`;
    const text = compact || visualWidth(labelled) > available ? key : labelled;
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
