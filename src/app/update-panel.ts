import { brandGradient, c, glyph, space, type } from '../core/theme.js';
import { pickIcon } from '../core/icons.js';
import { clipAnsiToVisualWidth, visualWidth, wrapAnsiWithIndent } from '../core/text.js';
import { animateFor, confirmation, easeOut, startConfirmation } from '../core/motion.js';
import { shimmer } from '../core/shimmer.js';
import { loadingLines } from '../core/components/spinner.js';
import { ListField } from './fields/list-field.js';
import { dataAge } from './chrome.js';
import { fmt, t } from '../i18n/index.js';
import { APP_INFO } from '../config/data.js';
import {
  installLatest,
  loadReleases,
  markInstalled,
  peekReleases,
  peekUpdateNotice,
  releasesFor,
  runsFromNpx,
  skipVersion,
  type ChangeKind,
  type Release,
  type UpdateNotice,
} from '../features/update-notice.js';

const TRACK_GROW_MS = 640;
const BADGE_SHIMMER_MS = 2400;
const SECTION_ORDER: readonly ChangeKind[] = ['feat', 'fix', 'perf'];
const RELEASES_PAGE = `${APP_INFO.repository}/releases`;

/** The header's few words about a new or just-installed version; undefined when there is nothing to say. */
export function updateBadge(notice = peekUpdateNotice(), now = Date.now()): string | undefined {
  const trans = t().update;
  if (!notice) return undefined;
  if (notice.kind === 'installed') {
    return c.success(
      `${pickIcon('✓', 'ok')} ${fmt(trans.badgeInstalled, { version: notice.latest })}`,
    );
  }
  if (notice.kind === 'updated') {
    return type.hint(
      `${pickIcon('✦', '*')} ${fmt(trans.badgeUpdated, { version: notice.current })} ${glyph.sep()} U`,
    );
  }
  if (notice.kind !== 'available') return undefined;
  const text = `${pickIcon('↑', '^')} ${fmt(trans.badgeAvailable, { version: notice.latest })}`;
  const fresh = now - notice.appearedAt < BADGE_SHIMMER_MS;
  return `${fresh ? shimmer(text, now - notice.appearedAt) : c.accent(text)} ${type.hint(`${glyph.sep()} U`)}`;
}

/** Starts the badge's sweep of light when a new version first shows up. */
export function animateBadge(notice = peekUpdateNotice()): void {
  if (notice?.kind === 'available') animateFor(BADGE_SHIMMER_MS);
}

type Outcome = { kind: 'installed' } | { kind: 'failed'; code: number } | { kind: 'skipped' };

export type PanelResult = 'close' | 'install' | undefined;

export class UpdatePanel {
  private trackAt = Date.now();
  private readonly notice: UpdateNotice;
  private field: ListField;
  private outcome: Outcome | undefined;
  private outcomeAt: number | undefined;
  private notesFailed = false;

  constructor(
    private readonly rerender: () => void,
    fetcher?: typeof fetch,
  ) {
    this.notice = peekUpdateNotice() ?? { kind: 'current', current: APP_INFO.version };
    this.field = this.actions();
    animateFor(TRACK_GROW_MS);
    if (!peekReleases()) {
      void loadReleases(fetcher).then((releases) => {
        if (!releases) this.notesFailed = true;
        this.trackAt = Date.now();
        animateFor(TRACK_GROW_MS);
        this.rerender();
      });
    }
  }

  private actions(): ListField {
    const trans = t().update;
    const options =
      this.notice.kind === 'available' && !this.outcome
        ? [
            ...(runsFromNpx() ? [] : [{ value: 'install', label: trans.actionInstall }]),
            { value: 'later', label: trans.actionLater },
            { value: 'skip', label: trans.actionSkip },
          ]
        : [{ value: 'close', label: trans.actionClose }];
    return new ListField({ options });
  }

  handleKey(key: string): PanelResult {
    if (key === '\x1b' || key === 'U') return 'close';
    const { selected } = this.field.handleKey(key);
    if (selected === 'install') return 'install';
    if (selected === 'skip' && this.notice.kind === 'available') {
      skipVersion(this.notice.latest);
      this.finish({ kind: 'skipped' });
      return undefined;
    }
    return selected === undefined ? undefined : 'close';
  }

  /** Runs npm in the foreground terminal; the caller has already left the full-screen view. */
  async install(): Promise<void> {
    if (this.notice.kind !== 'available') return;
    const trans = t().update;
    process.stdout.write(`\n${type.hint(trans.installing)}\n\n`);
    const code = await installLatest();
    if (code === 0) markInstalled(this.notice.latest);
    this.finish(code === 0 ? { kind: 'installed' } : { kind: 'failed', code });
  }

  private finish(outcome: Outcome): void {
    this.outcome = outcome;
    this.outcomeAt = startConfirmation();
    this.field = this.actions();
  }

  render(cols: number, rows: number, now = Date.now()): string[] {
    const trans = t().update;
    const all = peekReleases();
    const releases = all ? releasesFor(this.notice, all) : [];
    const heading = wrapAnsiWithIndent(type.heading(this.title()), cols, space.indent);
    const track = this.track(releases, cols, now);
    const outcome = this.outcomeLines(cols, now);
    const actions = this.field.render(Number.POSITIVE_INFINITY, cols);
    const fixed = heading.length + track.length + outcome.length + actions.length + 3;
    const notes = all
      ? this.notes(releases, cols, Math.max(2, rows - fixed))
      : this.notesFailed
        ? wrapAnsiWithIndent(
            type.hint(fmt(trans.notesFailed, { url: RELEASES_PAGE })),
            cols,
            space.indent,
          )
        : loadingLines(trans.loadingNotes, cols, now);
    return [
      ...heading,
      ...track,
      '',
      ...notes,
      '',
      ...outcome,
      ...(outcome.length > 0 ? [''] : []),
      ...actions,
    ];
  }

  private title(): string {
    const trans = t().update;
    if (this.notice.kind === 'available' && this.outcome?.kind === 'installed') {
      return fmt(trans.panelInstalled, { latest: `v${this.notice.latest}` });
    }
    if (this.notice.kind === 'available') {
      return fmt(trans.panelAvailable, { latest: `v${this.notice.latest}` });
    }
    if (this.notice.kind === 'updated') {
      return fmt(trans.panelUpdated, { current: `v${this.notice.current}` });
    }
    if (this.notice.kind === 'installed') {
      return fmt(trans.panelInstalled, { latest: `v${this.notice.latest}` });
    }
    return fmt(trans.panelCurrent, { current: `v${this.notice.current}` });
  }

  /** The versions between here and there as a line that grows from the installed one to the newest. */
  private track(releases: readonly Release[], cols: number, now: number): string[] {
    const trans = t().update;
    const ascending = [...releases].reverse();
    const newest = releases[0];
    const age = newest?.publishedAt
      ? dataAge(new Date(newest.publishedAt), new Date(now))
      : undefined;
    const from =
      this.notice.kind === 'available'
        ? this.notice.current
        : this.notice.kind === 'updated'
          ? this.notice.from
          : undefined;
    const meta = [
      ascending.length > 1 && this.notice.kind === 'available'
        ? fmt(trans.versionsBehind, { count: ascending.length })
        : undefined,
      age ? fmt(trans.publishedAt, { age }) : undefined,
    ].filter((part) => part !== undefined);
    const metaLine =
      meta.length > 0 ? [`${space.indent}${type.hint(meta.join(` ${glyph.sep()} `))}`] : [];
    if (!from || ascending.length === 0) return metaLine;

    const rule = pickIcon('─', '-');
    const node = pickIcon('○', 'o');
    const head = pickIcon('●', '*');
    const segment = rule.repeat(3);
    const nodes = ascending.map((_, index) => (index === ascending.length - 1 ? head : node));
    const plain = nodes.map((mark) => `${segment}${mark}`).join('');
    const target = ascending[ascending.length - 1]?.version ?? '';
    const ends = `v${from} ` + ` v${target}`;
    const width = cols - visualWidth(space.indent) - 3;
    if (visualWidth(ends) + visualWidth(plain) > width) {
      const arrow = `v${from} ${pickIcon('→', '->')} v${target}`;
      return [`${space.indent}${type.hint(arrow)}`, ...metaLine];
    }
    const grown = easeOut(this.trackAt, TRACK_GROW_MS, now);
    const cells = Array.from(plain);
    const shown = Math.round(cells.length * grown);
    const line =
      brandGradient(cells.slice(0, shown).join('')) + type.muted(cells.slice(shown).join(''));
    return [
      `${space.indent}${type.hint(`v${from}`)} ${line} ${type.label(`v${target}`)}`,
      ...metaLine,
    ];
  }

  private notes(releases: readonly Release[], cols: number, room: number): string[] {
    const trans = t().update;
    const sections: Record<ChangeKind, string> = {
      feat: trans.sectionFeat,
      fix: trans.sectionFix,
      perf: trans.sectionPerf,
    };
    const tagged = releases.length > 1;
    const groups = SECTION_ORDER.flatMap((kind) => {
      const items = releases.flatMap((release) =>
        release.changes
          .filter((change) => change.kind === kind)
          .map((change) => ({ text: change.text, version: release.version })),
      );
      if (items.length === 0) return [];
      return [
        [
          ...wrapAnsiWithIndent(type.label(sections[kind]), cols, space.indent),
          ...items.flatMap(({ text, version }) => {
            const sentence = text.charAt(0).toUpperCase() + text.slice(1);
            const tag = tagged ? ` ${type.hint(`v${version}`)}` : '';
            const hang = `${space.indent}${space.indent}  `;
            const [first = '', ...rest] = wrapAnsiWithIndent(
              `${type.body(sentence)}${tag}`,
              cols,
              hang,
            );
            const bullet = `${space.indent}${space.indent}${type.hint(glyph.bullet())} `;
            return [bullet + first.slice(hang.length), ...rest];
          }),
        ],
      ];
    });
    const lines = groups.flatMap((group, index) => (index > 0 ? ['', ...group] : group));
    if (lines.length === 0) return wrapAnsiWithIndent(type.hint(trans.noNotes), cols, space.indent);
    if (lines.length <= room) return lines;
    const total = releases.reduce((sum, release) => sum + release.changes.length, 0);
    const kept = lines.slice(0, Math.max(1, room - 1));
    const bullets = kept.filter((line) => line.includes(glyph.bullet())).length;
    const more = fmt(trans.moreChanges, { count: Math.max(1, total - bullets) });
    return [...kept, clipAnsiToVisualWidth(`${space.indent}${type.hint(more)}`, cols)];
  }

  private outcomeLines(cols: number, now: number): string[] {
    const trans = t().update;
    if (this.notice.kind === 'available' && !this.outcome && runsFromNpx()) {
      return wrapAnsiWithIndent(type.hint(trans.npxHint), cols, space.indent);
    }
    if (!this.outcome || this.notice.kind !== 'available') return [];
    const latest = `v${this.notice.latest}`;
    if (this.outcome.kind === 'failed') {
      return wrapAnsiWithIndent(
        c.warn(fmt(trans.installFailed, { code: this.outcome.code })),
        cols,
        space.indent,
      );
    }
    const text =
      this.outcome.kind === 'installed'
        ? fmt(trans.installed, { latest })
        : fmt(trans.skipped, { latest });
    return wrapAnsiWithIndent(confirmation(text, this.outcomeAt, now), cols, space.indent);
  }
}
