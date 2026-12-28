import type { ViewId } from './keys.js';
import type { AmbientSpec } from './ambient.js';
import type { SearchSources } from './search.js';
import type { TimetableMeeting } from '@nbtca/nbtcal/timetable';

export interface AppSize {
  rows: number;
  cols: number;
}

export interface AppContext {
  size: AppSize;
  bodyRows: number;
  signal?: AbortSignal;
  rerender(): void;
  resetScroll(): void;
  runClassic(fn: () => Promise<void>): Promise<void>;
  /**
   * Switches to another tab, then lets that tab's `enter` act on the intent.
   * With `returnHere`, closing the page that opens leads back to this one.
   */
  navigate(id: ViewId, intent?: ViewIntent, options?: { returnHere?: boolean }): void;
  quit(): void;
}

/** Why another tab sent the user here, so the page can open the right place. */
export type ViewIntent =
  | { kind: 'login' }
  | { kind: 'event'; uid: string; start: number }
  | { kind: 'doc'; path: string }
  | { kind: 'course'; name: string }
  | { kind: 'class'; meeting: TimetableMeeting }
  | { kind: 'yearRecap' };

/** Where the page's data stands, shown at the right end of the footer. */
export type ViewStatus =
  { kind: 'loading' } | { kind: 'fresh'; at: Date } | { kind: 'offline'; since?: Date };

export interface View {
  id: ViewId;
  title: string;
  load?(ctx: AppContext): Promise<void>;
  /**
   * Acts on an intent from another tab; called after the switch. Returns false when the page
   * lacks the data for it, so the app asks once more when loading ends.
   */
  enter?(intent: ViewIntent, ctx: AppContext): boolean;
  dispose?(): Promise<void> | void;
  render(ctx: AppContext): string[];
  handleKey?(key: string, ctx: AppContext): void;
  /** Where the user is, outermost first; replaces the wordmark in the header. */
  contextPath?(): readonly string[] | undefined;
  /** Keys this view adds on top of the global ones, for the help overlay. */
  shortcuts?(): readonly { key: string; label: string }[];
  /** A picture for the space the page's content leaves empty; omitted while the page is busy with a form or a list. */
  ambient?(): AmbientSpec | undefined;
  status?(): ViewStatus | undefined;
  isBusy?(): boolean;
  /** Waiting for content, as opposed to `isBusy`, which also covers a running animation. */
  isLoading?(): boolean;
  /** Names the sub-page on show, so the client can tell when Enter opened a new one. */
  page?(): string;
  /** The body is a plain scrollable document right now, with no cursor of its own. */
  scrollsBody?(): boolean;
  /** Moves the page's own cursor and returns its body line, or undefined at the edge so the body scrolls. */
  moveCursor?(step: -1 | 1): number | undefined;
  capturesInput?(): boolean;
  /** The page uses this key itself right now, so the app must not take it for a global action. */
  claimsKey?(key: string): boolean;
  /** What this page can offer to global search from data it already holds. */
  searchSource?(): Partial<SearchSources>;
  capturesPageKeys?(): boolean;
  handleBack?(ctx: AppContext): boolean;
  footerHint?(tabCount: number, cols: number, canScroll: boolean): string | undefined;
}
