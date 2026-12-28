import { startConfirmation } from '../../core/motion.js';
import path from 'node:path';
import {
  createNbtTimetableClient,
  timetableToIcs,
  type AcademicTerm,
  type NbtTimetableClient,
  type Timetable,
  type TimetableMeeting,
} from '@nbtca/nbtcal/timetable';
import type { AppContext, View, ViewIntent, ViewStatus } from '../view.js';
import type { SearchSources } from '../search.js';
import type { AmbientSpec } from '../ambient.js';
import { captureFooterHint, digitTabHint, fitFooterHint, passiveFooterHint } from '../chrome.js';
import { ListField, computeMaxVisible } from '../fields/list-field.js';
import { TextField } from '../fields/text-field.js';
import {
  renderSchedule,
  hubShortcuts,
  moreShortcuts,
  termProgress,
  type ScheduleViewState,
} from './schedule-render.js';
import {
  handleGridKey,
  todayGridCursor,
  cursorOnDay,
  KEY_ARROW_LEFT,
  KEY_ARROW_RIGHT,
  KEY_ENTER_CR,
  KEY_ENTER_LF,
} from './schedule-grid-cursor.js';
import { setVimKeysActive } from '../../core/vim-keys.js';
import { t } from '../../i18n/index.js';
import { pickIcon } from '../../core/icons.js';
import { glyph } from '../../core/theme.js';
import { AuthError } from '../../auth/errors.js';
import {
  loginWithStudentPassword,
  restoreNbtSession,
  type AuthenticatedNbtSession,
} from '../../auth/nbt-auth.js';
import { createSessionStore } from '../../auth/session-store.js';
import {
  resolveTerm,
  relevantTerms,
  writePrivateIcs,
  isSessionExpired,
  JWXT_ORIGIN,
  safeMessage,
} from '../../features/student-timetable.js';
import {
  termKey,
  loadWeekOne,
  saveWeekOne,
  saveTimetableCache,
  saveCurrentPointer,
  loadCurrentPointer,
  clearScheduleCache,
} from '../../features/schedule-store.js';
import {
  loadSchoolCalendarOrCache,
  peekCalendar,
  peekSchoolCalendar,
} from '../../features/calendar.js';
import { createStudentRecordsClient } from '../../features/student-records-client.js';
import { sameSlot } from '../../features/course-progress.js';
import { cachedSchoolDays, termSchedule } from '../../features/school-days.js';
import {
  currentAcademicWindow,
  inferWeekOneMonday,
  type AcademicWindow,
  type OnBreak,
} from '@nbtca/nbtcal';
import { sanitizeAcademicTerm, sanitizeTimetable } from '../../features/timetable-sanitize.js';
import { addLocalDays, parseLocalMonday } from '../../core/calendar-day.js';
import { StudentRecordsPanel } from './student-records.js';
import { cachedTerms, peekSchedule } from '../../features/schedule-view.js';
import {
  recapYear,
  termRecap,
  yearRecap,
  type RecapTerm,
  type TermRecap,
} from '../../features/term-recap.js';
import { CARD_MOTION_MS, recapCards } from './term-recap-render.js';
import { getCapabilities } from '../../core/capabilities.js';
import type { StudentRecordsKind } from '../../features/student-records-client.js';

let state: ScheduleViewState = { mode: 'loading' };
let session: AuthenticatedNbtSession | null = null;
let client: NbtTimetableClient | null = null;
let catalog: AcademicTerm[] = [];
let pendingId = '';
let pendingRecordsKind: StudentRecordsKind | null = null;
let recordsPanel: StudentRecordsPanel | null = null;
let lifecycleGeneration = 0;
let savedRefresh: 'running' | 'failed' | undefined;
const closingSessions = new WeakMap<AuthenticatedNbtSession, Promise<void>>();

function gridKeys(): { days: string; periods: string; enter: string } {
  return {
    days: pickIcon('← →', 'left/right'),
    periods: glyph.updown(),
    enter: glyph.enter(),
  };
}

function gridFooterHint(tabCount: number, cols: number): string {
  const trans = t();
  const dot = glyph.sep();
  const keys = gridKeys();
  const local = `${keys.days} ${trans.timetable.footerDay} ${dot} ${keys.periods} ${trans.timetable.footerClass} ${dot} ${keys.enter} ${trans.timetable.footerDetail}`;
  const labelled = `Esc ${trans.menu.hintBack} ${dot} q ${trans.menu.hintQuit}`;
  const quit = `Esc ${dot} q ${trans.menu.hintQuit}`;
  return fitFooterHint(
    cols,
    `${digitTabHint(tabCount)}${local} ${dot} ${labelled} ${dot} ${trans.help.hint}`,
    `${digitTabHint(tabCount)}${local} ${dot} ${labelled}`,
    `${digitTabHint(tabCount)}${local} ${dot} ${quit}`,
    `${local} ${dot} ${labelled}`,
    `${local} ${dot} ${quit}`,
    `${local} ${dot} Esc ${dot} q`,
    local,
    `Esc ${dot} q`,
    'q',
  );
}

const RECAP_STEPS: Readonly<Record<string, number>> = {
  [KEY_ARROW_RIGHT]: 1,
  [KEY_ENTER_CR]: 1,
  [KEY_ENTER_LF]: 1,
  l: 1,
  [KEY_ARROW_LEFT]: -1,
  h: -1,
};

function recapFooterHint(cols: number): string {
  const trans = t();
  const dot = glyph.sep();
  const page = `${pickIcon('← →', 'left/right')} ${trans.recap.footerPage}`;
  return fitFooterHint(
    cols,
    `${page} ${dot} Esc ${trans.menu.hintBack} ${dot} q ${trans.menu.hintQuit}`,
    `${page} ${dot} Esc ${dot} q`,
    page,
  );
}

function isLifecycleActive(ctx: AppContext, generation: number): boolean {
  return generation === lifecycleGeneration && ctx.signal?.aborted !== true;
}

async function closeSession(target: AuthenticatedNbtSession): Promise<void> {
  let closing = closingSessions.get(target);
  if (!closing) {
    closing = Promise.resolve()
      .then(() => target.close())
      .catch(() => undefined);
    closingSessions.set(target, closing);
  }
  await closing;
}

async function releaseSession(target: AuthenticatedNbtSession | null = session): Promise<void> {
  if (!target) return;
  if (session === target) {
    session = null;
    client = null;
    catalog = [];
  }
  await closeSession(target);
}

function returnToHub(): boolean {
  const tt = state.timetable;
  const backKey = state.key;
  const backWeekOne = state.weekOne;
  if (tt && backKey && backWeekOne) {
    const schedule = termSchedule(tt, backWeekOne);
    state = {
      mode: 'hub',
      key: backKey,
      ...(state.term ? { term: state.term } : {}),
      weekOne: backWeekOne,
      timetable: tt,
      gridCursor: state.gridCursor ?? todayGridCursor(schedule, tt.periods, new Date()),
      ...(state.exams ? { exams: state.exams } : {}),
    };
    return true;
  }
  return false;
}

function goToLoginId(errorMessage?: string): void {
  pendingId = '';
  setVimKeysActive(false);
  state = {
    mode: 'needsLoginId',
    ...(errorMessage === undefined ? {} : { errorMessage }),
    idField: new TextField({
      message: t().timetable.studentId,
      placeholder: t().timetable.studentIdHint,
    }),
  };
}

function buildPublicField(): ListField {
  return new ListField({
    options: [
      { value: 'login', label: t().timetable.publicLoginAction },
      { value: 'exams', label: t().records.exams },
      { value: 'grades', label: t().records.grades },
    ],
  });
}

async function goToPublic(ctx: AppContext, generation = lifecycleGeneration): Promise<void> {
  if (!isLifecycleActive(ctx, generation)) return;
  setVimKeysActive(true);
  state = { mode: 'public', publicField: buildPublicField() };
  ctx.rerender();
  try {
    const { calendar: cal, stale } = await loadSchoolCalendarOrCache(ctx.signal);
    if (!isLifecycleActive(ctx, generation)) return;
    const now = new Date();
    const windowEvents = cal.inRange(addLocalDays(now, -400), addLocalDays(now, 400));
    const publicWindow: AcademicWindow | OnBreak | null = currentAcademicWindow(windowEvents, now);
    state = { ...state, publicWindow, publicStale: stale };
  } catch {
    if (!isLifecycleActive(ctx, generation)) return;
    state = { ...state, publicWindow: null };
  }
  if (isLifecycleActive(ctx, generation)) ctx.rerender();
}

async function tryInferWeekOne(ctx: AppContext, generation: number): Promise<string | null> {
  try {
    const { calendar: cal } = await loadSchoolCalendarOrCache(ctx.signal);
    if (!isLifecycleActive(ctx, generation)) return null;
    const now = new Date();
    const events = cal.inRange(addLocalDays(now, -400), addLocalDays(now, 400));
    return inferWeekOneMonday(events, now);
  } catch {
    return null;
  }
}

function showsTimetable(): boolean {
  return state.timetable !== undefined && state.mode !== 'loading';
}

async function afterAuthenticated(
  ctx: AppContext,
  s: AuthenticatedNbtSession,
  generation: number,
): Promise<void> {
  if (!isLifecycleActive(ctx, generation)) {
    await closeSession(s);
    return;
  }
  const hadCache = showsTimetable();
  if (session && session !== s) await releaseSession(session);
  if (!isLifecycleActive(ctx, generation)) {
    await closeSession(s);
    return;
  }
  session = s;
  client = createNbtTimetableClient(s.timetableTransport, { baseUrl: JWXT_ORIGIN });
  try {
    const nextCatalog = (
      await client.listTerms(ctx.signal === undefined ? {} : { signal: ctx.signal })
    ).map(sanitizeAcademicTerm);
    if (!isLifecycleActive(ctx, generation)) return;
    catalog = nextCatalog;
    if (pendingRecordsKind) {
      const kind = pendingRecordsKind;
      pendingRecordsKind = null;
      await openStudentRecords(ctx, kind, generation);
      return;
    }
    const term = resolveTerm(catalog);
    const key = termKey(term);
    let weekOne = loadWeekOne(key);
    if (!weekOne) {
      weekOne = await tryInferWeekOne(ctx, generation);
      if (!isLifecycleActive(ctx, generation)) return;
      if (weekOne) saveWeekOne(key, weekOne);
    }
    if (!weekOne) {
      setVimKeysActive(false);
      state = {
        mode: 'needsWeekOne',
        key,
        term,
        errorMessage: t().timetable.weekOneAutoFailed,
        weekOneField: new TextField({
          message: t().timetable.weekOne,
          placeholder: t().timetable.weekOneHint,
        }),
      };
      ctx.rerender();
      return;
    }
    if (hadCache && state.key === key) {
      await refreshShownTimetable(client, ctx, term, key, weekOne, generation);
    } else {
      await fetchAndShowHub(ctx, term, key, weekOne, generation);
    }
  } catch (err) {
    if (!isLifecycleActive(ctx, generation)) return;
    if (isSessionExpired(err)) {
      createSessionStore().clear();
      await releaseSession(s);
      if (!hadCache) goToLoginId(t().timetable.expiredRelogin);
    } else {
      await releaseSession(s);
      if (!hadCache) state = { mode: 'error', errorMessage: safeMessage(err) };
    }
    if (hadCache) savedRefresh = 'failed';
    ctx.rerender();
  }
}

/** Replaces the data under the page the user is on, so a refresh never takes them off it. */
async function refreshShownTimetable(
  source: NbtTimetableClient,
  ctx: AppContext,
  term: AcademicTerm,
  key: string,
  weekOne: string,
  generation: number,
): Promise<void> {
  const timetable = sanitizeTimetable(
    await source.fetchTerm(term, ctx.signal === undefined ? {} : { signal: ctx.signal }),
  );
  if (!isLifecycleActive(ctx, generation)) return;
  saveTimetableCache(key, timetable);
  if (state.key !== key || !showsTimetable()) return;
  saveCurrentPointer(key, weekOne);
  const shown = state.detailMeeting;
  const detailMeeting = shown && matchingMeeting(timetable, shown);
  state = {
    ...state,
    term,
    weekOne,
    timetable,
    ...(detailMeeting ? { detailMeeting } : {}),
  };
  if (state.mode === 'meetingDetail') void loadDetailExtras(ctx);
  ctx.rerender();
}

async function fetchAndShowHub(
  ctx: AppContext,
  term: AcademicTerm,
  key: string,
  weekOne: string,
  generation = lifecycleGeneration,
): Promise<void> {
  if (!client || !isLifecycleActive(ctx, generation)) return;
  state = { mode: 'loading', statusMessage: t().calendar.loading };
  ctx.rerender();
  try {
    const timetable = sanitizeTimetable(
      await client.fetchTerm(term, ctx.signal === undefined ? {} : { signal: ctx.signal }),
    );
    if (!isLifecycleActive(ctx, generation)) return;
    const schedule = termSchedule(timetable, weekOne);
    saveTimetableCache(key, timetable);
    saveCurrentPointer(key, weekOne);
    state = {
      mode: 'hub',
      key,
      term,
      weekOne,
      timetable,
      gridCursor: todayGridCursor(schedule, timetable.periods, new Date()),
    };
  } catch (err) {
    if (!isLifecycleActive(ctx, generation)) return;
    if (isSessionExpired(err)) {
      createSessionStore().clear();
      await releaseSession();
      goToLoginId(t().timetable.expiredRelogin);
    } else {
      state = { mode: 'error', errorMessage: safeMessage(err) };
    }
  }
  if (isLifecycleActive(ctx, generation)) ctx.rerender();
}

async function refreshFromNetwork(ctx: AppContext, generation: number): Promise<void> {
  if (!isLifecycleActive(ctx, generation)) return;
  const hadCache = state.mode === 'hub';
  try {
    const store = createSessionStore();
    const persisted = store.load();
    if (!persisted) {
      if (!hadCache) await goToPublic(ctx, generation);
      return;
    }
    if (hadCache) {
      savedRefresh = 'running';
      ctx.rerender();
    }
    const restored = await restoreNbtSession(persisted);
    if (!isLifecycleActive(ctx, generation)) {
      await closeSession(restored);
      return;
    }
    await afterAuthenticated(ctx, restored, generation);
    if (isLifecycleActive(ctx, generation) && savedRefresh === 'running') {
      savedRefresh = undefined;
      ctx.rerender();
    }
  } catch (err) {
    if (!isLifecycleActive(ctx, generation)) return;
    if (hadCache) {
      savedRefresh = 'failed';
      ctx.rerender();
    } else {
      if (err instanceof AuthError && isSessionExpired(err)) {
        createSessionStore().clear();
      }
      await goToPublic(ctx, generation);
    }
  }
}

async function openStudentRecords(
  ctx: AppContext,
  kind: StudentRecordsKind,
  generation = ++lifecycleGeneration,
): Promise<void> {
  if (!isLifecycleActive(ctx, generation)) return;
  recordsPanel?.dispose();
  recordsPanel = null;
  pendingRecordsKind = kind;
  try {
    if (!session) {
      const saved = createSessionStore().load();
      if (!saved) {
        goToLoginId();
        ctx.rerender();
        return;
      }
      state = { ...state, mode: 'loading' };
      ctx.rerender();
      const restored = await restoreNbtSession(saved);
      await afterAuthenticated(ctx, restored, generation);
      return;
    }
    if (catalog.length === 0) {
      state = { ...state, mode: 'loading' };
      ctx.rerender();
      const nextCatalog = (
        await createNbtTimetableClient(session.timetableTransport, {
          baseUrl: JWXT_ORIGIN,
        }).listTerms(ctx.signal === undefined ? {} : { signal: ctx.signal })
      ).map(sanitizeAcademicTerm);
      if (!isLifecycleActive(ctx, generation)) return;
      catalog = nextCatalog;
    }
    const previousTerm = state.term ?? state.timetable?.term;
    const selected =
      catalog.find(
        (term) =>
          term.academicYear === previousTerm?.academicYear &&
          term.semester === previousTerm.semester,
      ) ?? resolveTerm(catalog);
    pendingRecordsKind = null;
    const panel: StudentRecordsPanel = new StudentRecordsPanel(
      kind,
      selected,
      relevantTerms(catalog),
      session.timetableTransport,
      () => isLifecycleActive(ctx, generation) && recordsPanel === panel,
      () => {
        pendingRecordsKind = panel.kind;
        createSessionStore().clear();
        recordsPanel?.dispose();
        recordsPanel = null;
        void releaseSession();
        goToLoginId(t().timetable.expiredRelogin);
        ctx.rerender();
      },
    );
    recordsPanel = panel;
    state = { ...state, mode: 'records' };
    await panel.load(ctx);
  } catch (error) {
    if (!isLifecycleActive(ctx, generation)) return;
    if (isSessionExpired(error)) {
      createSessionStore().clear();
      await releaseSession();
      goToLoginId(t().timetable.expiredRelogin);
    } else {
      state = { ...state, mode: 'error', errorMessage: safeMessage(error) };
    }
    ctx.rerender();
  }
}

let examsRequested: string | undefined;

/** Fetches this term's exams once per term so the detail page can show a course's exam; failures stay silent. */
/** Fetches the school calendar so days off and make-up days apply; the timetable shows meanwhile. */
function refreshSchoolDays(ctx: AppContext): void {
  const generation = lifecycleGeneration;
  const before = peekSchoolCalendar();
  void loadSchoolCalendarOrCache(ctx.signal)
    .then(({ calendar }) => {
      if (calendar !== before && isLifecycleActive(ctx, generation)) ctx.rerender();
    })
    .catch(() => undefined);
}

async function loadDetailExtras(ctx: AppContext): Promise<void> {
  const generation = lifecycleGeneration;
  const term = state.term ?? state.timetable?.term;
  if (!session || !term || state.exams || examsRequested === termKey(term)) return;
  examsRequested = termKey(term);
  try {
    const records = await createStudentRecordsClient(
      session.timetableTransport,
      JWXT_ORIGIN,
    ).fetchRecords('exams', term, ctx.signal);
    if (!isLifecycleActive(ctx, generation) || records.kind !== 'exams') return;
    const current = state.term ?? state.timetable?.term;
    if (!current || termKey(current) !== termKey(records.term)) return;
    state = { ...state, exams: records.items };
    ctx.rerender();
  } catch {
    examsRequested = undefined;
  }
}

function openDetail(meeting: TimetableMeeting, from: 'hub' | 'week', ctx?: AppContext): void {
  state = { ...state, mode: 'meetingDetail', detailMeeting: meeting, detailFrom: from };
  if (ctx) void loadDetailExtras(ctx);
}

/** Opens a meeting of the timetable on show, as if picked from the grid. */
function openMeeting(
  pick: (timetable: Timetable) => TimetableMeeting | undefined,
  ctx: AppContext,
): boolean {
  if (state.mode !== 'hub' && !returnToHub()) return false;
  const meeting = state.timetable && pick(state.timetable);
  if (!meeting) return false;
  openDetail(meeting, 'hub', ctx);
  return true;
}

/** The meeting in the same weekly slot, by weeks where two of them share it. */
function matchingMeeting(
  timetable: Timetable,
  wanted: TimetableMeeting,
): TimetableMeeting | undefined {
  const slot = timetable.meetings.filter((meeting) => sameSlot(meeting, wanted));
  return slot.find((meeting) => meeting.weeks.join() === wanted.weeks.join()) ?? slot[0];
}

function countClubEvents(): ((start: Date, end: Date) => number) | undefined {
  const calendar = peekCalendar();
  return calendar && ((start, end) => calendar.inRange(start, end).length);
}

function showRecap(recap: TermRecap): void {
  delete state.statusMessage;
  delete state.exportedPath;
  state = {
    ...state,
    mode: 'recap',
    recap: { recap, cards: recapCards(recap), index: 0, shownAt: Date.now() },
  };
}

/** The year's terms that are not saved yet, fetched and saved so the recap can cover the whole year. */
async function fetchYearTerms(
  year: number,
  saved: readonly RecapTerm[],
  signal: AbortSignal | undefined,
): Promise<{ terms: RecapTerm[]; complete: boolean }> {
  if (!client) return { terms: [], complete: false };
  const have = new Set(saved.map((term) => termKey(term.timetable.term)));
  const wanted = catalog.filter(
    (term) => term.academicYear === String(year - 1) || term.academicYear === String(year),
  );
  const terms: RecapTerm[] = [];
  let complete = true;
  for (const term of wanted) {
    const key = termKey(term);
    if (have.has(key)) continue;
    try {
      const timetable = sanitizeTimetable(
        await client.fetchTerm(term, signal === undefined ? {} : { signal }),
      );
      saveTimetableCache(key, timetable);
      const weekOneMonday = loadWeekOne(key);
      terms.push({ timetable, ...(weekOneMonday ? { weekOneMonday } : {}) });
    } catch (error) {
      if (signal?.aborted || isSessionExpired(error)) throw error;
      complete = false;
    }
  }
  return { terms, complete };
}

async function openYearRecap(ctx: AppContext, generation = lifecycleGeneration): Promise<void> {
  const now = new Date();
  const year = recapYear(now);
  const saved = cachedTerms();
  let terms = saved;
  let complete = false;
  if (client && catalog.length > 0) {
    state = { ...state, statusMessage: t().recap.yearLoading };
    delete state.exportedPath;
    ctx.rerender();
    try {
      const fetched = await fetchYearTerms(year, saved, ctx.signal);
      terms = [...saved, ...fetched.terms];
      complete = fetched.complete;
    } catch (error) {
      if (!isLifecycleActive(ctx, generation)) return;
      if (isSessionExpired(error)) {
        createSessionStore().clear();
        await releaseSession();
      }
    }
    if (!isLifecycleActive(ctx, generation) || state.mode !== 'hub') return;
  }
  const recap = yearRecap(terms, year, now, countClubEvents());
  if (!recap?.year) {
    state = { ...state, statusMessage: t().recap.yearEmpty };
    delete state.exportedPath;
  } else {
    showRecap({ ...recap, year: { ...recap.year, complete } });
  }
  ctx.rerender();
}

function startLogin(ctx: AppContext): void {
  pendingRecordsKind = null;
  if (session) void afterAuthenticated(ctx, session, lifecycleGeneration);
  else goToLoginId();
}

function logout(ctx: AppContext): void {
  const generation = ++lifecycleGeneration;
  pendingRecordsKind = null;
  recordsPanel?.dispose();
  recordsPanel = null;
  createSessionStore().clear();
  clearScheduleCache();
  void releaseSession();
  void goToPublic(ctx, generation);
}

function runHubAction(
  key: string,
  tt: Timetable,
  hubKey: string,
  hubWeekOne: string,
  ctx: AppContext,
): void {
  if (key === 'a' || key === 'c') {
    void openStudentRecords(ctx, key === 'a' ? 'exams' : 'grades');
    return;
  }
  if (key === 'w') {
    state = { ...state, mode: 'week' };
    return;
  }
  if (key === 't') {
    state = { ...state, mode: 'termDensity' };
    return;
  }
  if (key === 'r') {
    const recap = termRecap(tt, hubWeekOne, new Date(), countClubEvents());
    if (!recap) {
      state = { ...state, statusMessage: t().recap.empty };
      delete state.exportedPath;
      return;
    }
    showRecap(recap);
    return;
  }
  if (key === 'y') {
    void openYearRecap(ctx);
    return;
  }
  if (key === 'u') {
    state = { ...state, mode: 'unresolved' };
    return;
  }
  if (key === 's') {
    const options = relevantTerms(catalog).map((tm) => ({
      value: `${tm.academicYear}:${tm.semester}`,
      label: tm.academicYearLabel,
      ...(tm.current ? { hint: t().common.current } : {}),
    }));
    const note =
      options.length > 0
        ? undefined
        : session
          ? t().timetable.noTerms
          : t().timetable.termPickerNeedsLogin;
    if (!session && options.length === 0) {
      options.push({ value: '__login__', label: t().timetable.termPickerLoginAction });
    }
    options.push({ value: '__back__', label: t().common.back });
    state = {
      ...state,
      mode: 'termPicker',
      ...(note === undefined ? {} : { termPickerNote: note }),
      termField: new ListField({
        ...(note === undefined ? { title: t().timetable.hubSwitchTerm } : {}),
        options,
        maxVisible: computeMaxVisible(ctx.bodyRows),
      }),
    };
    return;
  }
  if (key === 'e') {
    try {
      const schoolDays = cachedSchoolDays(hubWeekOne);
      const ics = timetableToIcs(tt, {
        weekOneMonday: hubWeekOne,
        ...(schoolDays ? { schoolDays } : {}),
        calendarName: `NBT ${state.term?.academicYearLabel ?? ''}`,
      });
      const out = `timetable-${hubKey}.ics`;
      writePrivateIcs(out, ics);
      state = { ...state, exportedPath: path.resolve(out), exportedAt: startConfirmation() };
      delete state.statusMessage;
    } catch (error) {
      state = { ...state, statusMessage: safeMessage(error) };
      delete state.exportedPath;
    }
    return;
  }
  if (key === 'm') {
    const options = moreShortcuts().map((action) => ({
      value: action.key,
      label: action.label,
      hint: action.key,
    }));
    const title = t().timetable.hubMore;
    state = { ...state, mode: 'more', moreField: new ListField({ title, options }) };
    return;
  }
  if (key === 'x') logout(ctx);
}

export const scheduleView = {
  id: 'schedule',
  title: t().timetable.menuEntry,

  async load(ctx: AppContext): Promise<void> {
    const generation = ++lifecycleGeneration;
    savedRefresh = undefined;
    pendingRecordsKind = null;
    recordsPanel?.dispose();
    recordsPanel = null;
    if (!isLifecycleActive(ctx, generation)) return;
    const pointer = loadCurrentPointer();
    const saved = peekSchedule();
    if (pointer && saved) {
      const { timetable, weekOneMonday } = saved;
      const schedule = termSchedule(timetable, weekOneMonday);
      state = {
        mode: 'hub',
        key: pointer.termKey,
        weekOne: weekOneMonday,
        timetable,
        gridCursor: todayGridCursor(schedule, timetable.periods, new Date()),
      };
    } else {
      state = { mode: 'loading' };
    }
    ctx.rerender();
    refreshSchoolDays(ctx);
    await refreshFromNetwork(ctx, generation);
  },

  searchSource(): Partial<SearchSources> {
    const timetable = state.timetable ?? peekSchedule()?.timetable;
    return timetable ? { timetable } : {};
  },

  claimsKey(key: string): boolean {
    return state.mode === 'records' && key === '/';
  },

  enter(intent: ViewIntent, ctx: AppContext): boolean {
    if (intent.kind === 'course') {
      return openMeeting(
        ({ meetings }) => meetings.find((meeting) => meeting.courseName === intent.name),
        ctx,
      );
    }
    if (intent.kind === 'class') {
      return openMeeting((timetable) => matchingMeeting(timetable, intent.meeting), ctx);
    }
    if (intent.kind !== 'login' && intent.kind !== 'yearRecap') return false;
    if (intent.kind === 'yearRecap' && (state.mode === 'hub' || returnToHub())) {
      void openYearRecap(ctx);
      return true;
    }
    if (state.mode !== 'public') return false;
    startLogin(ctx);
    return true;
  },

  async dispose(): Promise<void> {
    lifecycleGeneration += 1;
    examsRequested = undefined;
    pendingRecordsKind = null;
    recordsPanel?.dispose();
    recordsPanel = null;
    setVimKeysActive(true);
    await releaseSession();
  },

  render(ctx: AppContext): string[] {
    if (state.mode === 'records' && recordsPanel) return recordsPanel.render(ctx);
    state.termField?.setMaxVisible(computeMaxVisible(ctx.bodyRows));
    return renderSchedule(state, new Date(), ctx.bodyRows, ctx.size.cols);
  },

  ambient(): AmbientSpec | undefined {
    if (state.mode === 'recap' && state.recap) {
      const { recap, cards, index } = state.recap;
      return index === cards.length - 1
        ? { kind: 'mountain', progress: recap.progress, weeks: recap.weeks }
        : undefined;
    }
    if (state.mode !== 'public' && state.mode !== 'hub') return undefined;
    const term = termProgress(state.publicWindow);
    return term === undefined ? undefined : { kind: 'mountain', ...term };
  },

  isBusy(): boolean {
    if (state.mode === 'records') return recordsPanel?.isBusy() ?? false;
    if (state.mode === 'recap' && state.recap && !getCapabilities().reducedMotion) {
      return Date.now() - state.recap.shownAt < CARD_MOTION_MS;
    }
    return state.mode === 'loading' || (showsTimetable() && savedRefresh === 'running');
  },

  /** Speaks up only while the saved timetable is being checked, or when that check failed. */
  status(): ViewStatus | undefined {
    if (!showsTimetable() || !state.timetable) return undefined;
    if (savedRefresh === 'running') return { kind: 'loading' };
    return savedRefresh === 'failed'
      ? { kind: 'offline', since: state.timetable.fetchedAt }
      : undefined;
  },

  isLoading(): boolean {
    if (state.mode === 'records') return recordsPanel?.isLoading() ?? false;
    return state.mode === 'loading';
  },

  page(): string {
    if (state.mode === 'records') return `records|${recordsPanel?.page() ?? ''}`;
    return `${state.mode}|${state.detailMeeting?.courseName ?? ''}`;
  },

  scrollsBody(): boolean {
    return state.mode === 'records' && !recordsPanel?.capturesPageKeys();
  },

  contextPath(): readonly string[] | undefined {
    return state.mode === 'records' ? recordsPanel?.contextPath() : undefined;
  },

  shortcuts(): readonly { key: string; label: string }[] {
    if (state.mode === 'records') return recordsPanel?.shortcuts() ?? [];
    if (state.mode === 'public') {
      const records = t().records;
      return [
        { key: 'a', label: records.exams },
        { key: 'c', label: records.grades },
      ];
    }
    if ((state.mode !== 'hub' && state.mode !== 'week') || !state.timetable) return [];
    const trans = t();
    const keys = gridKeys();
    const grid = [
      { key: keys.days, label: trans.timetable.helpSwitchDay },
      { key: keys.periods, label: trans.timetable.helpPickClass },
      { key: keys.enter, label: trans.timetable.helpOpenClass },
    ];
    if (state.mode === 'week') return [...grid, { key: 't', label: trans.timetable.weekToday }];
    const actions = [...hubShortcuts(state.timetable), ...moreShortcuts()];
    return [...grid, ...actions.map(({ key, label }) => ({ key, label }))];
  },

  capturesInput(): boolean {
    if (state.mode === 'records') return recordsPanel?.capturesInput() ?? false;
    return (
      state.mode === 'needsLoginId' ||
      state.mode === 'needsLoginPassword' ||
      state.mode === 'needsWeekOne'
    );
  },

  capturesPageKeys(): boolean {
    if (state.mode === 'records') return recordsPanel?.capturesPageKeys() ?? false;
    return state.mode === 'public' || state.mode === 'termPicker' || state.mode === 'more';
  },

  footerHint(tabCount: number, cols = Number.POSITIVE_INFINITY): string | undefined {
    if (state.mode === 'records')
      return recordsPanel?.footerHint(tabCount, cols) ?? passiveFooterHint(tabCount, cols);
    const capturing =
      state.mode === 'needsLoginId' ||
      state.mode === 'needsLoginPassword' ||
      state.mode === 'needsWeekOne';
    if (capturing) return captureFooterHint(cols);
    const passive =
      state.mode === 'loading' ||
      state.mode === 'authenticating' ||
      state.mode === 'error' ||
      state.mode === 'meetingDetail' ||
      state.mode === 'unresolved' ||
      state.mode === 'termDensity';
    if (passive) return passiveFooterHint(tabCount, cols);
    if (state.mode === 'recap') return recapFooterHint(cols);
    return state.mode === 'hub' || state.mode === 'week'
      ? gridFooterHint(tabCount, cols)
      : undefined;
  },

  handleBack(ctx: AppContext): boolean {
    if (state.mode === 'records') {
      if (recordsPanel?.handleBack()) return true;
      recordsPanel?.dispose();
      recordsPanel = null;
      if (!returnToHub()) void goToPublic(ctx);
      return true;
    }
    if (state.mode === 'needsLoginId') {
      pendingRecordsKind = null;
      void goToPublic(ctx);
      return true;
    }
    if (state.mode === 'needsWeekOne') {
      void goToPublic(ctx);
      return true;
    }
    if (state.mode === 'needsLoginPassword') {
      goToLoginId();
      return true;
    }
    if (state.mode === 'meetingDetail') {
      if (state.detailFrom === 'week') {
        state = { ...state, mode: 'week' };
        return true;
      }
      return returnToHub();
    }
    if (
      state.mode === 'week' ||
      state.mode === 'recap' ||
      state.mode === 'unresolved' ||
      state.mode === 'termPicker' ||
      state.mode === 'more' ||
      state.mode === 'termDensity'
    ) {
      return returnToHub();
    }
    return false;
  },

  handleKey(key: string, ctx: AppContext): void {
    switch (state.mode) {
      case 'public': {
        if (key === 'a' || key === 'c') {
          void openStudentRecords(ctx, key === 'a' ? 'exams' : 'grades');
          return;
        }
        const result = state.publicField?.handleKey(key);
        if (result?.selected === 'exams' || result?.selected === 'grades') {
          void openStudentRecords(ctx, result.selected);
        } else if (result?.selected === 'login') {
          startLogin(ctx);
        }
        return;
      }
      case 'records':
        if (key === 'x' && recordsPanel?.acceptsActions()) logout(ctx);
        else recordsPanel?.handleKey(key, ctx);
        return;
      case 'needsLoginId': {
        const result = state.idField?.handleKey(key);
        if (result?.cancelled) {
          void goToPublic(ctx);
          return;
        }
        if (result?.submitted !== undefined) {
          pendingId = result.submitted;
          state = {
            mode: 'needsLoginPassword',
            passwordField: new TextField({
              message: t().timetable.password,
              placeholder: t().timetable.passwordHint,
              secret: true,
            }),
          };
        }
        return;
      }
      case 'needsLoginPassword': {
        const result = state.passwordField?.handleKey(key);
        if (result?.cancelled) {
          goToLoginId();
          return;
        }
        if (result?.submitted !== undefined) {
          const password = result.submitted;
          const generation = lifecycleGeneration;
          setVimKeysActive(true);
          state = { mode: 'authenticating', statusMessage: t().timetable.loginWillSave };
          ctx.rerender();
          void loginWithStudentPassword(
            pendingId,
            password,
            ctx.signal === undefined ? {} : { signal: ctx.signal },
          )
            .then(async (s) => {
              try {
                if (!isLifecycleActive(ctx, generation)) {
                  await closeSession(s);
                  return;
                }
                const snapshot = await s.snapshot();
                if (!isLifecycleActive(ctx, generation)) {
                  await closeSession(s);
                  return;
                }
                createSessionStore().save(snapshot);
                await afterAuthenticated(ctx, s, generation);
              } catch (error) {
                await closeSession(s);
                throw error;
              }
            })
            .catch((err: unknown) => {
              if (!isLifecycleActive(ctx, generation)) return;
              goToLoginId(safeMessage(err));
              ctx.rerender();
            });
        }
        return;
      }
      case 'needsWeekOne': {
        const result = state.weekOneField?.handleKey(key);
        if (result?.cancelled) {
          void goToPublic(ctx);
          return;
        }
        if (result?.submitted !== undefined) {
          const trimmed = result.submitted.trim();
          let valid = true;
          try {
            parseLocalMonday(trimmed);
          } catch {
            valid = false;
          }
          const targetKey = state.key;
          const targetTerm = state.term;
          if (!valid || !targetKey || !targetTerm) {
            state = { ...state, errorMessage: t().timetable.weekOneHint };
            return;
          }
          saveWeekOne(targetKey, trimmed);
          setVimKeysActive(true);
          void fetchAndShowHub(ctx, targetTerm, targetKey, trimmed, lifecycleGeneration);
        }
        return;
      }
      case 'hub': {
        const tt = state.timetable;
        const hubKey = state.key;
        const hubWeekOne = state.weekOne;
        if (!tt || !hubKey || !hubWeekOne) return;
        {
          const schedule = termSchedule(tt, hubWeekOne);
          const now = new Date();
          const cursor = state.gridCursor ?? todayGridCursor(schedule, tt.periods, now);
          const week = Math.max(1, schedule.weekAt(now));
          const nav = handleGridKey(key, cursor, tt, week, hubWeekOne);
          if (nav.kind === 'moveCursor') {
            state = { ...state, gridCursor: nav.cursor };
            return;
          }
          if (nav.kind === 'openDetail') {
            openDetail(nav.meeting, 'hub', ctx);
            return;
          }
        }

        if ([...hubShortcuts(tt), ...moreShortcuts()].some((shortcut) => shortcut.key === key)) {
          runHubAction(key, tt, hubKey, hubWeekOne, ctx);
        }
        return;
      }
      case 'more': {
        const picked = moreShortcuts().some((shortcut) => shortcut.key === key)
          ? key
          : state.moreField?.handleKey(key).selected;
        if (picked === undefined) return;
        const { timetable, key: hubKey, weekOne } = state;
        if (!timetable || !hubKey || !weekOne || !returnToHub()) return;
        runHubAction(picked, timetable, hubKey, weekOne, ctx);
        return;
      }
      case 'week': {
        const tt = state.timetable;
        const weekOne = state.weekOne;
        if (!tt || !weekOne) {
          returnToHub();
          return;
        }
        const schedule = termSchedule(tt, weekOne);
        const now = new Date();
        const cursor = state.gridCursor ?? todayGridCursor(schedule, tt.periods, now);
        const currentWeek = Math.max(1, schedule.weekAt(now));
        const week = state.viewWeek ?? currentWeek;
        const lastWeek = Math.max(currentWeek, ...tt.meetings.flatMap((m) => m.weeks));
        if (key === 't') {
          state = { ...state, gridCursor: todayGridCursor(schedule, tt.periods, now) };
          delete state.viewWeek;
          return;
        }
        const turn =
          key === KEY_ARROW_LEFT && cursor.weekday === 1 && week > 1
            ? { week: week - 1, weekday: 7 as const }
            : key === KEY_ARROW_RIGHT && cursor.weekday === 7 && week < lastWeek
              ? { week: week + 1, weekday: 1 as const }
              : undefined;
        if (turn) {
          state = {
            ...state,
            viewWeek: turn.week,
            gridCursor: cursorOnDay(schedule, turn.week, turn.weekday, cursor.period),
          };
          return;
        }
        const nav = handleGridKey(key, cursor, tt, week, weekOne);
        if (nav.kind === 'moveCursor') {
          state = { ...state, gridCursor: nav.cursor };
          return;
        }
        if (nav.kind === 'openDetail') {
          openDetail(nav.meeting, 'week', ctx);
          return;
        }
        if (nav.kind === 'emptyCell') return;
        returnToHub();
        return;
      }
      case 'meetingDetail': {
        if (state.detailFrom === 'week') {
          state = { ...state, mode: 'week' };
          return;
        }
        returnToHub();
        return;
      }
      case 'unresolved':
      case 'termDensity': {
        returnToHub();
        return;
      }
      case 'recap': {
        if (!state.recap) {
          returnToHub();
          return;
        }
        const step = RECAP_STEPS[key];
        if (step === undefined) return;
        const index = state.recap.index + step;
        if (index >= state.recap.cards.length) {
          returnToHub();
          return;
        }
        if (index < 0) return;
        state = { ...state, recap: { ...state.recap, index, shownAt: Date.now() } };
        return;
      }
      case 'termPicker': {
        const result = state.termField?.handleKey(key);
        if (!result?.selected) return;
        if (result.selected === '__back__') {
          returnToHub();
          return;
        }
        if (result.selected === '__login__') {
          goToLoginId();
          return;
        }
        const term = resolveTerm(catalog, result.selected);
        const newTermKey = termKey(term);
        const weekOne = loadWeekOne(newTermKey);
        if (!weekOne) {
          setVimKeysActive(false);
          state = {
            mode: 'needsWeekOne',
            key: newTermKey,
            term,
            weekOneField: new TextField({
              message: t().timetable.weekOne,
              placeholder: t().timetable.weekOneHint,
            }),
          };
          return;
        }
        void fetchAndShowHub(ctx, term, newTermKey, weekOne, lifecycleGeneration);
        return;
      }
      case 'loading':
      case 'authenticating':
      case 'error':
        return;
    }
  },
} satisfies View;
