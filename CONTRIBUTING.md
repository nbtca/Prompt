# Contributing to NBTCA Prompt

Thanks for helping. This guide covers setting up the project, checking a
change, and getting it merged.

## Set up

You need Node.js 20.12 or newer and npm.

```bash
git clone https://github.com/nbtca/Prompt.git
cd Prompt
npm ci
npm run dev
```

`npm run dev` runs the client from source with `tsx`. To run what users get,
build first and run the output:

```bash
npm run build
node dist/index.js
```

Check changes in the built client, not only in `npm run dev`. Some problems,
such as missing assets, appear only in the build.

## Check a change

```bash
npm run check
```

This runs Prettier, ESLint, the type checker, the unit tests, the CLI contract
tests in `scripts/test-cli.sh`, the package check, and `npm audit`. CI runs the
same command on Node.js 20.12, 22, and 24, and runs the unit tests again with
`TZ=America/Los_Angeles` to catch code that assumes the campus time zone.

Run one test file while you work:

```bash
npx vitest run src/features/today.test.ts
```

Tests run with temporary config and state directories, so they never read your
own timetable or settings.

## Project layout

| Path                                             | What it holds                                                    |
| ------------------------------------------------ | ---------------------------------------------------------------- |
| `src/app/`                                       | The full-screen client: the frame, tabs, global search, and help |
| `src/app/views/`                                 | One view per tab, each with its own renderer                     |
| `src/features/`                                  | Data and logic shared by the client and the CLI                  |
| `src/core/`                                      | Terminal text, colors, motion, and components                    |
| `src/i18n/locales/`                              | Chinese and English strings                                      |
| `src/cli.ts`                                     | Command-line commands                                            |
| `src/today.ts`, `src/prompt.ts`, `src/remind.ts` | Commands that skip loading the full CLI so they start fast       |

Every user-facing string goes in both `zh.json` and `en.json`, with its type in
`src/i18n/index.ts`.

## Commits and pull requests

- Write commit messages in English and follow
  [Conventional Commits](https://www.conventionalcommits.org): `fix(tui): ...`,
  `feat(cli): ...`. Use a short imperative subject.
- Keep each commit to one logical change, and make sure each one passes
  `npm run check` on its own.
- Explain why in the commit body: what is wrong without the change, and what a
  user sees after it.
- Open pull requests against `main`. Maintainers squash-merge them.

Write Chinese UI text in natural, complete sentences. Prefer what a careful
person would say over a word-for-word translation of the English string.

## Shared changes with nbtcal

Timetable, academic, and calendar parsing live in
[`@nbtca/nbtcal`](https://github.com/nbtca/nbtcal). To test a change that needs
an unpublished nbtcal:

1. Build and pack nbtcal.
2. After `npm ci` here, extract the tarball into `node_modules/@nbtca/nbtcal`.
3. Set `NBTCA_NBTCAL_TARBALL` to the tarball's absolute path when you run
   `npm run check`, so the isolated package check uses the same candidate.

`npm ci` restores the published package. Publish nbtcal before raising Prompt's
dependency to the new API version.

## Releases

Releases bump the patch version only, as in 1.6.4 to 1.6.5. A release is a pull
request that changes the version in `package.json` and `package-lock.json`.
After it merges, a maintainer pushes a `v<version>` tag on the merge commit, and
the publish workflow checks that the tag matches `package.json`, publishes to
npm with provenance, and creates the GitHub release.

## Security

Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) describes, not
in a public issue. Never include credentials, cookies, raw campus responses,
exam arrangements, grades, or personal calendars in an issue.
