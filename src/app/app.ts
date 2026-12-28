import { ansi, ensureCursorRestored } from '../core/canvas.js';
import { composeFrameLines, computeBodyRows, diffFrame } from './frame.js';
import { frameWidth } from '../core/theme.js';
import {
  isPrintableKey,
  KeyStreamDecoder,
  pastedText,
  routeGlobalKey,
  type GlobalKeyResult,
  type ViewId,
} from './keys.js';
import {
  captureFooterHint,
  renderHeader,
  renderFooter,
  resolveChromeLayout,
  statusText,
} from './chrome.js';
import type { AppContext, AppSize, View, ViewIntent } from './view.js';
import { homeView } from './views/home.js';
import { planAmbient, withAmbient } from './ambient.js';
import { needsOnboarding, resolveDecoration } from '../config/preferences.js';
import { Welcome } from './welcome.js';
import { scheduleView } from './views/schedule.js';
import { docsView } from './views/docs.js';
import { eventsView } from './views/events.js';
import { settingsView } from './views/settings.js';
import { getAppTabs } from './tabs.js';
import { renderHelp } from './help.js';
import { layered } from './overlay.js';
import { GlobalSearch, type SearchSources } from './search.js';
import { REVEAL_FRAME_MS, REVEAL_MAX_MS, revealDuration, revealFrame } from './reveal.js';
import { getCapabilities } from '../core/capabilities.js';
import { animateFor, needsFrame } from '../core/motion.js';
import { setVimKeysActive } from '../core/vim-keys.js';
import { t } from '../i18n/index.js';
import { BUSY_FRAME_MS } from '../core/components/spinner.js';
import { peekSchedule } from '../features/schedule-view.js';
import { promptClass, promptLine } from '../features/prompt-line.js';
import { useUnicodeIcons } from '../core/icons.js';
import { UpdatePanel, animateBadge, updateBadge } from './update-panel.js';
import { startUpdateCheck } from '../features/update-notice.js';

const TAB_GLOW_MS = 240;
// A load that finishes within this never shows its indicator, so fast pages do not flash.
const LOADING_GRACE_MS = 400;
const CTRL_O = '\x0f';
const CTRL_Z = '\x1a';
const FOCUS_IN = '\x1b[I';
const FOCUS_OUT = '\x1b[O';

export interface RunAppOptions {
  /** A tab and intent to open right after start, as if another tab had sent the user there. */
  open?: { view: ViewId; intent: ViewIntent };
}

export async function runApp(options: RunAppOptions = {}): Promise<void> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return;

  let view: ViewId = 'home';
  let scroll = 0;
  let running = true;
  let suspended = false;
  let entered = false;
  const lifecycle = new AbortController();
  const keyDecoder = new KeyStreamDecoder();
  let keyFlushTimer: ReturnType<typeof setTimeout> | undefined;
  let clockTimer: ReturnType<typeof setTimeout> | undefined;
  let busyTimer: ReturnType<typeof setTimeout> | undefined;
  let frameTimer: ReturnType<typeof setTimeout> | undefined;
  let revealAt: number | undefined;
  let tabGlowAt: number | undefined;
  let jumpedFrom: { view: ViewId; scroll: number } | undefined;
  let returnTo: { view: ViewId; scroll: number; opened: ViewId; under: string } | undefined;
  let searchedFrom: { view: ViewId; scroll: number } | undefined;
  let wasLoading = false;
  let loadingSince: number | undefined;
  let focused = true;
  let helpOpen = false;
  let search: GlobalSearch | undefined;
  let updatePanel: UpdatePanel | undefined;
  let welcome: Welcome | undefined = needsOnboarding() ? new Welcome() : undefined;
  let painted: { cols: number; lines: string[] } | undefined;
  let lastBody = { length: 0, height: 0 };
  let title: string | undefined;

  const viewIds = getAppTabs().map((tab) => tab.id);

  const nativeViews: Partial<Record<ViewId, View>> = {
    home: homeView,
    schedule: scheduleView,
    docs: docsView,
    events: eventsView,
    settings: settingsView,
  };
  const pendingLoads = new Map<ViewId, Promise<void>>();

  function loadView(id: ViewId): void {
    const target = nativeViews[id];
    if (!target?.load || pendingLoads.has(id)) return;
    const pending = target
      .load(ctx)
      .catch(() => undefined)
      .finally(() => pendingLoads.delete(id));
    pendingLoads.set(id, pending);
  }

  function terminalSize(): AppSize {
    return { rows: process.stdout.rows || 24, cols: process.stdout.columns || 80 };
  }

  function size(): AppSize {
    const terminal = terminalSize();
    return { rows: terminal.rows, cols: frameWidth(terminal.cols) };
  }

  const ctx: AppContext = {
    signal: lifecycle.signal,
    get size(): AppSize {
      return size();
    },
    get bodyRows(): number {
      const { rows } = size();
      const chrome = resolveChromeLayout(rows);
      return computeBodyRows(rows, chrome.headerLines, chrome.footerLines);
    },
    rerender(): void {
      render();
    },
    resetScroll(): void {
      scroll = 0;
    },
    runClassic(fn: () => Promise<void>): Promise<void> {
      return runClassic(fn);
    },
    navigate(id: ViewId, intent?: ViewIntent, options?: { returnHere?: boolean }): void {
      const from = { view, scroll };
      returnTo = undefined;
      helpOpen = false;
      search = undefined;
      updatePanel = undefined;
      if (id === view) startReveal();
      switchTo(id);
      if (!intent) return;
      const target = nativeViews[id];
      const pending = pendingLoads.get(id);
      const act = (): boolean => {
        if (!running || view !== id) return true;
        const under = target?.page?.();
        const done = target?.enter?.(intent, ctx) ?? true;
        if (options?.returnHere && under !== undefined && target?.page?.() !== under) {
          returnTo = { ...from, opened: id, under };
        }
        render();
        return done;
      };
      if (!act() && pending) void pending.then(act);
    },
    quit(): void {
      quit();
    },
  };

  function render(): void {
    if (suspended || !running) return;
    const { rows, cols } = size();
    const terminalCols = terminalSize().cols;
    const active = nativeViews[view];
    const tabs = getAppTabs();
    const chrome = resolveChromeLayout(rows);
    const glowing = tabGlowAt !== undefined && Date.now() - tabGlowAt < TAB_GLOW_MS;
    if (!glowing) tabGlowAt = undefined;
    const header = renderHeader(
      tabs,
      view,
      cols,
      chrome.headerLines,
      active?.contextPath?.(),
      glowing,
      welcome ? undefined : updateBadge(),
    );
    const activeTab = tabs.find((tab) => tab.id === view);
    const plan = planAmbient(view, active?.ambient?.(), resolveDecoration());
    const loadingNow = active?.isLoading?.() === true;
    if (!loadingNow) loadingSince = undefined;
    else loadingSince ??= Date.now();
    const waiting = loadingSince !== undefined && Date.now() - loadingSince < LOADING_GRACE_MS;
    const body = welcome
      ? welcome.render(cols, ctx.bodyRows)
      : search
        ? search.render(cols, ctx.bodyRows)
        : updatePanel
          ? layered(
              active?.render(ctx) ?? [],
              updatePanel.render(Math.min(cols, 72), ctx.bodyRows - 2),
              cols,
              ctx.bodyRows,
            )
          : helpOpen
            ? layered(
                active?.render(ctx) ?? [],
                renderHelp(activeTab?.title ?? '', active?.shortcuts?.() ?? [], tabs.length, cols),
                cols,
                ctx.bodyRows,
              )
            : waiting
              ? []
              : withAmbient(active?.render(ctx) ?? [], plan, cols, ctx.bodyRows);
    const bodyScroll =
      search || helpOpen || updatePanel
        ? search || updatePanel
          ? 0
          : scroll
        : active?.capturesInput?.()
          ? Number.MAX_SAFE_INTEGER
          : scroll;
    const loading = loadingNow;
    if (wasLoading && !loading && !helpOpen && !search) startReveal();
    wasLoading = loading;
    const height = computeBodyRows(rows, chrome.headerLines, chrome.footerLines);
    lastBody = { length: body.length, height };
    const footer = renderFooter(
      view,
      cols,
      tabs.length,
      welcome
        ? welcome.footerHint()
        : search
          ? captureFooterHint(cols)
          : updatePanel
            ? captureFooterHint(cols)
            : helpOpen
              ? t().help.close
              : active?.footerHint?.(tabs.length, cols, body.length > height),
      chrome.footerLines,
      (helpOpen || active?.scrollsBody?.() === true ? scrollPercent() : undefined) ??
        (welcome || search || helpOpen || updatePanel ? undefined : statusText(active?.status?.())),
    );
    const frame = composeFrameLines(header, body, footer, rows, terminalCols, bodyScroll);
    const lines = revealing(frame, header.length, Math.max(header.length, rows - footer.length));
    const patch = diffFrame(painted?.cols === terminalCols ? painted.lines : undefined, lines);
    painted = { cols: terminalCols, lines };
    if (patch) process.stdout.write(ansi.beginSync + patch + ansi.endSync);
    // Nobody is watching an unfocused window, so it waits for focus instead of animating.
    scheduleBusyTick(focused && active?.isBusy?.() === true);
    if (focused && needsFrame()) scheduleFrame();
  }

  function maxScroll(): number {
    return Math.max(0, lastBody.length - lastBody.height);
  }

  function scrollPercent(): string | undefined {
    const max = maxScroll();
    if (max === 0) return undefined;
    return `${Math.round((Math.min(scroll, max) / max) * 100)}%`;
  }

  function scrollTo(next: number): void {
    scroll = Math.min(Math.max(0, next), maxScroll());
    render();
  }

  function startReveal(): void {
    if (getCapabilities().reducedMotion) return;
    revealAt = Date.now();
    animateFor(REVEAL_MAX_MS);
  }

  function revealing(frame: string[], start: number, end: number): string[] {
    if (revealAt === undefined) return frame;
    const elapsed = Date.now() - revealAt;
    if (elapsed >= revealDuration(end - start)) {
      revealAt = undefined;
      return frame;
    }
    return revealFrame(frame, start, end, elapsed, ' '.repeat(terminalSize().cols));
  }

  function handleViewKey(target: View, key: string): void {
    const before = target.page?.();
    target.handleKey?.(key, ctx);
    if (target.page?.() === before) return;
    if (!returnIfClosed() && target.isLoading?.() !== true) startReveal();
  }

  /** Goes back to the page that opened this one once the user has closed it. */
  function returnIfClosed(): boolean {
    if (returnTo?.opened !== view || nativeViews[view]?.page?.() !== returnTo.under) return false;
    const back = returnTo;
    returnTo = undefined;
    switchTo(back.view);
    scrollTo(back.scroll);
    return true;
  }

  function scheduleFrame(): void {
    frameTimer ??= setTimeout(() => {
      frameTimer = undefined;
      render();
    }, REVEAL_FRAME_MS);
  }

  function scheduleBusyTick(busy: boolean): void {
    if (busy && running && busyTimer === undefined) {
      busyTimer = setTimeout(() => {
        busyTimer = undefined;
        render();
      }, BUSY_FRAME_MS);
      return;
    }
    if (busy || busyTimer === undefined) return;
    clearTimeout(busyTimer);
    busyTimer = undefined;
  }

  function dispatchKey(key: string): void {
    if (key === '\x03') {
      process.exitCode = 130;
      quit();
      return;
    } // Ctrl-C always quits, even mid-capture.
    if (key === CTRL_Z && process.platform !== 'win32') {
      suspendToShell();
      return;
    }
    if (key === FOCUS_IN || key === FOCUS_OUT) {
      focused = key === FOCUS_IN;
      if (focused) {
        updateTitle();
        render();
      }
      return;
    }
    const pasted = pastedText(key);
    if (pasted !== undefined) {
      handlePaste(pasted);
      return;
    }
    if (welcome) {
      if (key === 'q') {
        quit();
        return;
      }
      if (welcome.handleKey(key)) welcome = undefined;
      render();
      return;
    }
    if (search) {
      handleSearchKey(key);
      return;
    }
    if (updatePanel) {
      handleUpdateKey(updatePanel, key);
      return;
    }
    const active = nativeViews[view];
    if (active?.capturesInput?.() && key !== '\x1b') {
      handleViewKey(active, key);
      render();
      return;
    }
    if (key === CTRL_O && jumpedFrom) {
      const back = jumpedFrom;
      jumpedFrom = undefined;
      helpOpen = false;
      switchTo(back.view);
      scrollTo(back.scroll);
      return;
    }
    if (key === '/' && !active?.claimsKey?.(key)) {
      openSearch();
      return;
    }
    if (key === 'U' && !active?.claimsKey?.(key)) {
      helpOpen = false;
      updatePanel = new UpdatePanel(render);
      startReveal();
      render();
      return;
    }
    if (key === '?' || (helpOpen && key === '\x1b')) {
      helpOpen = !helpOpen;
      scroll = 0;
      startReveal();
      render();
      return;
    }
    const g = routeGlobalKey(key, viewIds, view);
    if (g.quit) {
      quit();
      return;
    }
    if (helpOpen) {
      scrollBody(g);
      return;
    }
    if (g.back) {
      if (active?.handleBack?.(ctx)) {
        if (returnIfClosed()) return;
        scroll = 0; // the new sub-view's content height has nothing to do with the old one's
        startReveal();
        render();
        return;
      }
      jumpedFrom = undefined;
      returnTo = undefined;
      switchTo('home');
      return;
    }
    if (g.switchTo) {
      jumpedFrom = undefined;
      returnTo = undefined;
      switchTo(g.switchTo);
      return;
    }
    if (g.scrollBy && active?.capturesPageKeys?.()) {
      active.handleKey?.(key, ctx);
      scroll = 0;
      render();
      return;
    }
    const cursorLine =
      g.scrollLines === undefined ? undefined : active?.moveCursor?.(g.scrollLines);
    if (cursorLine !== undefined) {
      scrollTo(Math.min(Math.max(scroll, cursorLine - lastBody.height + 1), cursorLine));
      return;
    }
    if ((g.scrollBy || active?.scrollsBody?.()) && scrollBody(g)) return;
    if (active) handleViewKey(active, key);
    render();
  }

  /** Pasted text goes only into a field that is taking text, and never runs as shortcuts. */
  function handlePaste(text: string): void {
    const line = text.split('\n', 1)[0] ?? '';
    if (!line) return;
    const active = nativeViews[view];
    if (search?.typing) handleSearchKey(line);
    else if (!welcome && !search && active?.capturesInput?.()) {
      handleViewKey(active, line);
      render();
    }
  }

  function suspendToShell(): void {
    suspended = true;
    leave();
    process.once('SIGCONT', () => {
      if (!running) return;
      enter();
      suspended = false;
      render();
    });
    process.kill(process.pid, 'SIGTSTP');
  }

  function searchSources(): SearchSources {
    const merged: SearchSources = {};
    for (const target of Object.values(nativeViews)) Object.assign(merged, target.searchSource?.());
    return merged;
  }

  function openSearch(): void {
    helpOpen = false;
    searchedFrom = { view, scroll };
    search = new GlobalSearch(searchSources);
    startReveal();
    setVimKeysActive(false);
    render();
  }

  function closeSearch(): void {
    search = undefined;
    setVimKeysActive(true);
  }

  function handleSearchKey(key: string): void {
    if (!search) return;
    const typing = search.typing;
    const outcome =
      key === '\x1b' && search.back() ? undefined : search.handleKey(key, ctx.bodyRows);
    if (outcome === 'close') {
      closeSearch();
      render();
      return;
    }
    if (outcome) {
      closeSearch();
      jumpedFrom = searchedFrom;
      ctx.navigate(outcome.target.view, outcome.target.intent);
      return;
    }
    if (typing && !search.typing) startReveal();
    // j/k type letters into the query but move through the results.
    setVimKeysActive(!search.typing);
    render();
  }

  function handleUpdateKey(panel: UpdatePanel, key: string): void {
    const result = panel.handleKey(key);
    if (result === 'close') {
      updatePanel = undefined;
      startReveal();
    }
    if (result === 'install') {
      void runClassic(() => panel.install());
      return;
    }
    render();
  }

  function scrollBody(g: GlobalKeyResult): boolean {
    if (g.scrollBy) scrollTo(scroll + g.scrollBy * Math.max(1, ctx.bodyRows - 2));
    else if (g.scrollTo === 'top') scrollTo(0);
    else if (g.scrollTo === 'end') scrollTo(maxScroll());
    else if (g.scrollLines !== undefined) scrollTo(scroll + g.scrollLines);
    else return false;
    return true;
  }

  function dispatchKeys(keys: readonly string[]): void {
    for (let index = 0; index < keys.length && running && !suspended; index += 1) {
      let key = keys[index];
      if (key === undefined) continue;

      if ((search?.typing || nativeViews[view]?.capturesInput?.()) && isPrintableKey(key)) {
        while (index + 1 < keys.length) {
          const next = keys[index + 1];
          if (next === undefined || !isPrintableKey(next)) break;
          key += next;
          index += 1;
        }
      }
      dispatchKey(key);
    }
  }

  function updateTitle(): void {
    if (!entered) return;
    const schedule = peekSchedule();
    const line = promptLine(schedule ? promptClass(schedule) : undefined, useUnicodeIcons());
    const next = line || 'NBTCA Prompt';
    if (next === title) return;
    title = next;
    process.stdout.write(ansi.title(next));
  }

  function scheduleClock(): void {
    if (!running) return;
    clockTimer = setTimeout(
      () => {
        clockTimer = undefined;
        updateTitle();
        render();
        scheduleClock();
      },
      60_000 - (Date.now() % 60_000),
    );
  }

  function clearKeyFlush(): void {
    if (keyFlushTimer === undefined) return;
    clearTimeout(keyFlushTimer);
    keyFlushTimer = undefined;
  }

  function onKey(data: Buffer): void {
    clearKeyFlush();
    revealAt = undefined;
    dispatchKeys(keyDecoder.write(data));
    if (!running || suspended || !keyDecoder.hasPending) return;
    keyFlushTimer = setTimeout(() => {
      keyFlushTimer = undefined;
      dispatchKeys(keyDecoder.flush());
    }, 20);
  }

  function enter(): void {
    if (entered || lifecycle.signal.aborted) return;
    entered = true;
    painted = undefined;
    keyDecoder.reset();
    ensureCursorRestored();
    try {
      process.stdout.write(
        ansi.enterAlt + ansi.hideCursor + ansi.pasteOn + ansi.focusOn + ansi.pushTitle,
      );
      title = undefined;
      updateTitle();
      if (process.stdin.isTTY) process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.on('data', onKey);
    } catch (error) {
      leave();
      throw error;
    }
  }

  function leave(): void {
    if (!entered) return;
    entered = false;
    clearKeyFlush();
    keyDecoder.reset();
    process.stdin.removeListener('data', onKey);
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdout.write(
      ansi.popTitle + ansi.focusOff + ansi.pasteOff + ansi.showCursor + ansi.leaveAlt,
    );
    process.stdin.pause();
  }

  function switchTo(id: ViewId): void {
    scroll = 0;
    if (id !== view) {
      startReveal();
      if (getCapabilities().motion !== 'none') {
        tabGlowAt = Date.now();
        animateFor(TAB_GLOW_MS);
      }
    }
    view = id;
    loadView(id);
    render();
  }

  async function runClassic(fn: () => Promise<void>): Promise<void> {
    suspended = true;
    leave();
    try {
      await fn();
    } catch (err) {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    }
    if (!running) return;
    enter();
    suspended = false;
    render();
  }

  function onResize(): void {
    render();
  }

  function onExit(): void {
    leave();
  }

  function onSigint(): void {
    process.exitCode = 130;
    quit();
  }

  function onSigterm(): void {
    process.exitCode = 143;
    quit();
  }

  function onSighup(): void {
    process.exitCode = 129;
    quit();
  }

  let resolveRun: () => void;
  const done = new Promise<void>((resolve) => {
    resolveRun = resolve;
  });

  function quit(): void {
    if (!running) return;
    running = false;
    lifecycle.abort();
    if (clockTimer !== undefined) {
      clearTimeout(clockTimer);
      clockTimer = undefined;
    }
    scheduleBusyTick(false);
    clearTimeout(frameTimer);
    frameTimer = undefined;
    revealAt = undefined;
    try {
      leave();
    } finally {
      process.stdout.removeListener('resize', onResize);
      process.removeListener('exit', onExit);
      process.removeListener('SIGINT', onSigint);
      process.removeListener('SIGTERM', onSigterm);
      process.removeListener('SIGHUP', onSighup);
      resolveRun();
    }
  }

  process.on('exit', onExit);
  process.stdout.on('resize', onResize);
  process.once('SIGINT', onSigint);
  process.once('SIGTERM', onSigterm);
  process.once('SIGHUP', onSighup);

  try {
    enter();
    loadView('home');
    if (options.open) ctx.navigate(options.open.view, options.open.intent);
    render();
    scheduleClock();
    void startUpdateCheck(
      () => {
        animateBadge();
        render();
      },
      { signal: lifecycle.signal },
    ).catch(() => undefined);
    await done;
  } finally {
    quit();
    await Promise.allSettled(
      Object.values(nativeViews).map(async (target) => {
        await target.dispose?.();
      }),
    );
  }
}
