# NBTCA Prompt

Club events, the school calendar, your campus timetable, exams, grades, and the
NBTCA knowledge base in one terminal app. Cached public content and timetables
stay readable offline. Exam and grade queries require a connection.

[![npm version](https://img.shields.io/npm/v/@nbtca/prompt)](https://www.npmjs.com/package/@nbtca/prompt)
[![License](https://img.shields.io/npm/l/@nbtca/prompt)](LICENSE)

![The Events tab: the next event with a countdown, upcoming events, and browse options](.github/screenshot.webp)

## Install

Requires Node.js 20.12 or newer.

```bash
npm install --global @nbtca/prompt
nbtca
```

Or try it without installing: `npx @nbtca/prompt`.

## Interactive mode

`nbtca` opens a full-screen client. Press `1`–`5` or `Tab` to switch tabs, `/`
to search events, docs, and your courses from any tab (pinyin initials work,
so `gdsx` finds 高等数学), `Ctrl+O` to go back to
where you searched from, and `?` to list every key on the current page. The first launch asks for your language and whether
your terminal shows Unicode symbols.

- **Home**: the date and teaching week, today's classes, and the next club
  events. Before you log in, `Enter` opens the campus login. All of it sits over a seascape that
  follows the campus sun and moon. Solar terms bring rain or snow, and New
  Year, the Spring Festival, the Lantern Festival, and the Mid-Autumn Festival
  light up the night. An owl keeps watch between 01:00 and 05:00, and March
  marks the club's founding in 2002.
- **Schedule**: the current term, week, and next break. Log in to the campus
  system to see your timetable and export it to any calendar app as `.ics`.
  Press `a` for personal exam arrangements or `c` for grades. Both are also
  available from the public Schedule menu before login. Use `←` / `→` to switch
  between exams and grades, `↑` / `↓` or `PgUp` / `PgDn` to select courses, and
  `Enter` to read full details. Press `/` to search by course name or code, `f`
  to filter upcoming exams or unpublished and void grades, and `s` to change
  terms. Wide terminals show details beside the list.
  Press `w` for the full week; `←` on Monday and `→` on Sunday turn to the
  previous or next week, and `t` returns to this one. `Enter` on a class shows
  its periods, progress through the term, and next session.
  Press `r` for a term recap: how many classes you had, early starts, your
  fullest day, the course and room you saw most, and club events held in the
  same weeks. Near the end of term, Home tells you the recap is ready.
- **Events**: a countdown to the next event, plus week and month views, search,
  history, and a one-year activity heatmap. Subscribe in your calendar hands
  `webcal://ical.nbtca.space` to your calendar app, which then keeps the club
  calendar up to date by itself. Tall terminals also draw the past
  year as a star map: one star per event, colored by kind, with nearby events
  of a kind joined into constellations.
- **Docs**: read and search the knowledge base. It works even when GitHub is
  unreachable. The last documents you read sit at the top of the menu.
- **Settings**: language, icons, colors, and decoration (pictures on every
  page, on Home only, or off).

Pages reveal from the top when they open, the list cursor slides onto the row
you move to, and a saved export shows in green for a moment before it fades to
gray. Page and cursor motion lasts under half a second, and any key finishes it
at once. Set
`NBTCA_MOTION=basic` to keep only the color fades, or `NBTCA_MOTION=none`
(or `NBTCA_NO_MOTION=1`) to turn motion off. It is also off in CI and without
color.

The first load needs a network connection. Cached events and school calendars
remain available without an age limit; a failed refresh shows a cached-data notice.
Docs are available offline after reading them or loading them through search,
subject to the local cache's 4 MiB size limit.

## Commands

```text
nbtca events [--today|--week|--month] [--search=<q>] [--json]
nbtca events --subscribe [--open]
nbtca today [--json]
nbtca remind [--before=<minutes>]
nbtca schedule login|terms|export|logout
nbtca exams [--term=2025-2] [--json] [--one-shot]
nbtca exams --output=exams.ics [--term=2025-2]
nbtca grades [--term=2025-2] [--json] [--one-shot]
nbtca status [--watch]
nbtca prompt [--json] [--shell=fish|zsh|bash|tmux]
nbtca docs
nbtca website|github|roadmap|repair [--open]
nbtca lang zh|en
nbtca update
```

`nbtca --help` lists every command and flag. Add `--plain` for output without
color.

Service checks wait up to 15 seconds by default. Use `--timeout=<ms>` to change
the limit. A timeout is shown separately from an offline result and appears as
`timedOut: true` in JSON. Failed public checks still return a nonzero exit code.

Exam and grade queries default to the current term. Use `--term` to select
another term, or press `s` in the interactive results. Press `r` to refresh
or `x` to log out.
Exam times remain unavailable until the school publishes them. Grades retain
the school's original numeric or textual result; Prompt does not calculate an
overall GPA. Records stay in memory and are not cached. `--json` writes them to
standard output, so keep redirected output private.

In the interactive client, a grade published since your last look stays hidden
as `▒▒▒ new` until you open it with `Enter`. To know which grades are new,
Prompt keeps a salted fingerprint of each course whose result it has seen,
never the result itself. Logging out removes the fingerprints.

Use `nbtca exams --output=exams.ics` to export a private calendar for a calendar
app. Export requires a published time for every exam; it fails before writing if
any time is unavailable. Authentication stays in Prompt. The `nbtcal/academic`
module owns academic queries, parsing, calendar conversion and ICS serialization.

Prompt never stores your password. A saved campus session gets user-only file
permissions. See [SECURITY.md](SECURITY.md).

## Reminders

`nbtca remind` stays running and reminds you before each class and club event
today, 10 minutes ahead by default. Change the lead with `--before=5`. Each
reminder prints a line, rings the bell, and asks the terminal for a desktop
notification. iTerm2, WezTerm, Ghostty, Kitty, Windows Terminal, GNOME
Terminal, and foot show one. Inside tmux, run `tmux set -g allow-passthrough
on` first. Like `nbtca today`, it reads the saved timetable and events feed,
and it refreshes the feed every 30 minutes.

## Shell prompt

`nbtca prompt` prints the class in progress or the next class today, such as
`● Calculus · 3-201 · 17 min left`, and prints nothing otherwise. It reads only
the saved timetable, never the network, so it is fast enough to run on every
prompt. Print the setup line for your shell and add it to your shell config:

```bash
nbtca prompt --shell=fish >> ~/.config/fish/config.fish
nbtca prompt --shell=zsh >> ~/.zshrc
```

`--shell=bash` and `--shell=tmux` work the same way. `--json` prints the same
class as an object, or `null`, for other prompt tools. While the interactive
client is open, the terminal title shows the same line.

## Development

```bash
npm ci
npm run check
```

For unpublished changes shared with `nbtcal`, build and pack that repository,
then extract the candidate package into `node_modules/@nbtca/nbtcal` after
`npm ci`. Set `NBTCA_NBTCAL_TARBALL` to the tarball's absolute path when running
`npm run check` so the isolated package check uses the same candidate. `npm ci`
restores the published dependency. Publish `nbtcal` before updating Prompt's
registry dependency to the new API version.

## License

MIT
