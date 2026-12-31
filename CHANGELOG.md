# Changelog

## Unreleased (on `main`)

## 1.9.0 — 2026-12-31

The game tester — one command that tests the whole app and writes a report. New and optional; existing adapters run unchanged.

- **`game-tester` skill** (installed by `init` into `.claude/skills/game-tester/`): say "quick test" (~45 min) or "full test"
  (hours). Runs the tests and bots, rules / UX / UI / understanding checks, an AI play session and the lessons check in a fixed
  order, and writes `docs/TEST-REPORT-<date>.md` (steps, evidence, observed / simulated / predicted, top 5 fixes). Never
  changes app code, never approves pictures, never pushes to main.
- **`game-tester-checker` agent:** read-only; rejects a report whose findings lack evidence or overstate confidence.
- **Tester memory** `.claude/game-tester/` (lessons L1–L7, state, run log, cases) — written once, never overwritten.
- **Shared docs** copied into `docs/` if missing: `PLAY-TOGETHER-AND-LESSONS.md` — one file to hand from app to app: the coached-game
  prompt (v4) at the top, the lessons at the bottom (25 patterns from the Dragonbane player, each with a check question, and its
  log) — and `game-app-testing-guide.md` (84 checks). The tester merges newer patterns from this package before each run.
- First built and piloted in dragonbane-player.

## 1.8.0 — 2026-12-24

Human understanding — does a person who has never played know what to do? New and optional; existing adapters run unchanged.

- **`play-bots understand`** (`lib/understand.js`, `core/ux/understand.js`): fixed checks on every screen — an empty box with no
  idea to tap, buttons that don't say when to pick them, unexplained game words, rulebook talk, a result that reads like an
  amount, “they” / “it” without saying who, help naming a tab that isn't there, cut-off words, no way out, one box with two
  names. Uses `adapter.ui.screens` when there is no `understand` block. `--strict` fails on an unclear screen.
- **AI beginners** — agents `comprehension-beginner` (careful / hurried) and `comprehension-marker`: ten questions per screen
  (`pack` → read → `mark` → one list, worst first), or a whole game on `understand play`, a phone that refuses a tap until the
  questions are answered and checks the words given as proof against the screen.
- **`--was`**: screens that confused a real person, on the git revision they saw; the checks must find them again.
- `init` adds `bots:understand` and the two agents; `doctor` shows the screens.

## 1.7.0 — 2026-12-13

UX stage 4 — the last of the 24 upgrades. Existing adapters run unchanged (new checks only add warnings, except a control the keyboard can't reach and an interruption that loses saved data).

- **Learning curve:** the newbie does every task three times on the same device (`u.attempt`);
  `not-easier`, `still-needs-help`, `repeat-stall`; a table in the report. Budgets count the first time.
- **Interruptions** part-way through a task, then carrying on: reload, a week away, a phone call,
  turning the phone, losing the connection. `lost-work` (fail) when saved data is gone,
  `not-recovered`, `lost-place`. Replaces the 1.3 check (which only looked at the screen after).
- **Keyboard only** persona (Tab / Shift+Tab / arrows / Enter): `not-keyboard` (fail),
  `far-by-keyboard`, `no-focus-ring`. **Voice control** persona: `label-not-in-name`.
- **Rulebook words:** `ux.terms` → `off-book`.
- **Trends:** `play-bots trends` and `bots/history/<part>.json` from run, explore, health, rules,
  ui and ux (UX history moved from `bots/reports/ux-history.json`); every run says what got worse.
- The screen-reader order check reads from the `main` landmark; bots find a control by the words
  it shows as well as its name.
- `init` adds `bots:trends`; personas: 23.

## 1.6.0 — 2026-12-13

UI checks — does every screen still look right? New and optional; existing adapters run unchanged.

- **`play-bots ui`** (`lib/ui.js`) and the adapter's `ui` block (screens + how to open each):
  **pictures** of every screen in light and dark on a phone and a desktop, compared in the browser
  with the approved ones in `bots/approved/ui/` (commit them); a new or changed look fails until
  **`--approve`** (all) or `--approve <screen>`; the report shows approved | now | difference.
  **Odd screens** (320 px, on its side, tablet, 200% text) and the normal sizes are checked for
  sideways scroll, things off the edge or sticking out of their panel, cut text, overlapping
  controls and fixed bars covering the screen (problems outlined in red). **Longer text** (+40%)
  reports what newly breaks. **Consistency** across screens: fonts, text sizes, the same button
  looking different, close buttons, the main button, nearly identical colours. `format: "jpeg"`
  for textured apps.
- `core/ux/layout.js` (page script), `lib/verbs.js` (the `u` verbs, shared with `rules`).
- `preparePage` takes page options (viewport, colour scheme).
- `init` adds the script `bots:ui`; `doctor` reports the UI block.
- The demo game has a `ui` block and approved pictures.

## 1.5.0 — 2026-12-13

Rules checks — does the app follow the book? New and optional; existing adapters run unchanged.

- **`play-bots rules`** (`lib/rules.js`) and the adapter's `rulebook` block: **dice** fairness
  through the real Roll button (χ² at p = 0.001, a face that never comes up, a success rate as a
  z-test; `from` reuses another check's rolls), the rulebook's worked **examples** and **edge**
  values with set dice through one adapter hook (`setDice`), **random** characters / states made
  through the screen and checked against the rules (`rules: [ids]` counts each), and planted
  changes to the game's **data** numbers (a regex picks them; caught by a case or a random check,
  `--deep` adds the quick bot set). Report `bots/reports/rules/`.
- **Rules coverage** lists rules whose `cite` names no page (`noPage`).
- `init` adds the script `bots:rules`.
- The demo game has a dice hook (`window.__coinDice`) and a complete `rulebook` block.

## 1.4.1 — 2026-12-13

- **fakefire: server time on a phone with a wrong clock.** A device's not-yet-acknowledged
  `ServerValue.TIMESTAMP` and its push ids now use its clock corrected by the server's offset (the
  snapshot carries the hub's `now`), as the SDK does. Before, a phone 10 minutes slow briefly put its
  own new line 10 minutes back in a time-ordered list (`--chaos clocks`, found in Dragonbane).
- **Speed is measured like real hosting:** the static server gzips text when the browser asks.
  Dragonbane's first load on a slow connection went from 7.7 s (uncompressed) to 3.5 s.

## 1.4.0 — 2026-12-13

Functionality checks — does the app keep working? All new and optional; existing adapters run unchanged.

- **`play-bots explore`** (`lib/explore.js`): a bot taps around at random with no task (untried
  controls first, odd text in fields, Escape now and then), maps every screen and reports page
  errors, dead ends (a dialog you can close is not one; after a dead end it restarts), sideways
  scrolling, controls that changed nothing (note), slow taps, links leaving the app, screens many
  taps deep (note) and listed screens never reached. Seeded; `--quick` is a stable gate.
- **`play-bots health`** (`lib/health.js`): old saves in `bots/saves/` still open and keep their
  data (`health save <name> [--app <old checkout>]` makes one); a new version mid-game (a reload
  mid-session and between sessions) loses nothing and play carries on; many sessions in a row
  (memory, elements, saved data, time per session, long tasks); first load on a slow connection
  against budgets, and offline after one visit when there is a service worker. History in
  `bots/history/health.json`.
- **`run --chaos [spikes,clocks,offline,stranger]`**: long hold-ups (order kept), phones with
  clocks off, phones dropping offline once play has begun, and a stranger probing every place in
  the data under the security rules (`fakefire.strangerProbe`; `network(mode).public` lists places
  meant to be open).
- **Failures are replayed** with the same seed and a picture of every step (`opts.trace`): passing
  then = **flaky** (shown, doesn't fail the run; `--no-rerun` to skip); failing = real, with a
  step-by-step trail in the report. Real failures from fresh seeds are saved to
  `bots/regressions.json`; quick runs replay the newest five (`adapter.regressionsInQuick`),
  `run --regressions` all of them, `run --forget <id>` removes one. The report lists a problem seen
  in several modes once at the top.
- **fakefire:** a one-off read (`once` / `get`) is answered from the server's data plus the
  device's own pending writes, as Firebase does — it used to read the device's copy, which could
  still be catching up (found by the chaos hold-ups: a join code looked "invalid"). Hub option
  `spikes`; `hub.rules`.
- **Runner hooks:** `opts.afterSession(ctx, i)`, `opts.reloadAt` + `opts.onReload`,
  `opts.beforeClose`, `opts.extraInit`, `opts.trace` / `traceLength`.
- `init` adds the scripts `bots:explore` and `bots:health`.

## 1.3.2 — 2026-12-12

- **The app-update check works.** It faked a deploy by intercepting `service-worker.js` with a
  browser route, but Chromium's service-worker update check is fetched by the browser itself and
  never passes through page/context routes — so no new version was ever served and every app was
  reported with "no update prompt", whatever it did. The new version is now served by the static
  server: `serve(root)` returns `override(path, fn)`, which rewrites one file as it is sent, and
  the update check uses it. Found by blade-runner-player, whose prompt works (its own test serves a
  changed file) but always failed the check.
- `lib/ux.js` exports `updateCheck` (used by the self-test).

## 1.3.1 — 2026-12-05

Accuracy fixes to the UX bots (fewer false warnings):

- A button filled with a gradient (background-image) counts as filled — main buttons painted that way were read as plain, so screens wrongly showed "no clear next step".
- The attention check no longer flags a result (the adapter's `ux.result`) for catching the eye — showing it is the point.
- A game word counts as explained when it sits inside an explained element ("+D6" in a tap-to-explain tag), not only when it is the whole text. Tappable words inside a sentence are exempt from the tap-target size (as WCAG 2.5.8 exempts inline targets).
- A scrollable strip (overflow auto/scroll) is not a cut-off label; only clipped text is.
- Phone personas tap with touch events (`touchscreen.tap`), desktop personas click — ghost-tap guards in apps usually apply to touch only.
- `ux.accept` now also covers findings the run itself adds (lost place, screen-reader order, rage taps, interruptions…), not only the per-screen checks.
- Tappable words inside a sentence are not counted as the screen's choices or next step.
- The screen-reader order check reads only the open dialog (the page behind it is hidden by `aria-modal`).

## 1.3.0 — 2026-12-04

- **UX bots** (`play-bots ux`): is the app easy to use? Personas (21: newbie, non-RPG player, RPG
  veteran, rules veteran, GM, child, parent with child, second language, impatient, cautious, lost,
  skimmer, chaos, 200% text, screen reader, one-handed, small phone, tablet, colour-blind, low
  light, bad network) play the adapter's `ux.tasks` through the screen by visible label. Every
  screen is checked (`core/ux/checks.js`): dead ends, a result dialog with only ✕, no feedback,
  unnamed controls, sideways scroll, budgets, errors, axe — fail; no primary action, choice
  overload, jargon, reading level, target size, thumb reach, attention, contrast, cut-off, dead /
  rage taps, wandering, slow, help needed — warn. Plus interruptions (reload / a week later /
  background), undo, an app-update prompt check, screen-reader reading order, pixel baselines,
  heatmaps, an ease score with history, A/B variants, replay with video, shrink (delta debugging),
  `compare`. Report `bots/reports/ux/`. Exit 1 on a fail.
- **The AI stranger:** `play-bots ux drive` (screen-only daemon driver: look, glance, predict, tap,
  ok/surprise, stuck, quiz/answer, explain, critic, interrupt, end) and the `ux-stranger` agent;
  sessions merge into the report.
- **"I'm stuck" button** for human testers (`ux install-stuck`, `ux stuck <file>`, `drive new --from`).
- `init` installs the `ux-stranger` agent, scripts `bots:ux` / `bots:ux:all` (and `prebots:ux` on
  main), `.gitignore` `bots/.ux-drive/`. New dependency `axe-core`. coin-quest has a `ux` block.
  Self-test 61 checks.
- Found while porting the first game (Dragonbane), all game-neutral: a **blocked** finding (the
  next step sits under a tour bubble, a docked card or a toast — taps land on the wrong thing);
  `ux.firstLaunch` (tasks start as a first launch, without the adapter's bot `initScript`);
  `u.sees(label)` to branch on what is on screen; large text as the root font size (how phones
  and browsers scale text) instead of page zoom; reading level from prose only; a question's equal
  answers are not "no primary"; controls inside a closed `<details>` are not on screen; colours
  from `color-mix()` are read correctly; unlabelled findings name the element's class; the current tab or mode (`aria-current` / `aria-selected`) is not a next step; a control missing (or covered) within two taps of the persona's own reload / going back is `lost-place` (warn), not a stall; each persona pauses before a tap like a person (`pauseMs`, 350 ms; impatient 120, chaos 100); page chrome (header, nav) is not a cover; `find` scrolls instantly and sideways too.
- Contract: additive (`ux` block); adapters without it run as before (`play-bots ux` says how to add one).

## 1.2.0 — 2026-11-30

- **Rules coverage.** Adapters list every rule their rulebook defines in `rules` (`checked` /
  `manual` / `gap`, with a reason for the last two); referee checks report through the new
  `ctx.verify(bot, ruleId, findings)`, which counts that the check ran. The report opens with a
  rules matrix (checked and how often, **checked but not exercised**, manual, gaps, and verify ids
  missing from the inventory); the terminal prints a coverage line; `coverage.json` is written.
  `run --strict-coverage` fails on unexercised checks or a missing/invalid inventory. No inventory
  → the report says coverage is unknown (a warning, not a failure).
- **Mutants.** `play-bots mutate` plants each adapter mutant (`{ id, rule, file, find, replace,
  modes? }`) in the file as it is served and reports it caught (by a rules / invariant /
  consistency finding), missed, or stale. Files on disk are never changed. Exit 1 on missed/stale.
- `doctor` shows the inventory and mutants. `init`'s starter adapter, the project skill and
  `/play-bots:port` now start from the inventory. coin-quest has both. Self-test 47 checks.
- Contract: additive (`rules`, `mutants`, `ctx.verify`); adapters without them run as before.

## 1.1.0 — 2026-11-29

- fakefire: a stand-in for the **v9+ modular SDK** (`core/fakefire/modular.js`). Apps that `import { … } from ".../firebasejs/<v>/firebase-database.js"` now run a phone each. Database, anonymous auth and app functions are wrappers over the same stand-in, so rules, delay and offline behave alike. `onChild*` listeners are not supported.
- fakefire fix: a write the server held (it arrived before an earlier one) resolved its promise at once. Code waiting on it could then read data that wasn't there yet. Writes now resolve when they really land, and reads wait for this device's earlier writes, as one real connection keeps order.
- Screen: a `data-bot-value` reading on a non-field (a button, a chip) is no longer overwritten by the element's `.value` (a button's is `""`). Fields still read their live value.
- coin-quest: new mode `p2-tabs-modular` (the same game on the modular SDK).
- fakefire: read rules see Firebase's `query` object (a listener's `orderByChild` / `equalTo` / limits), so query-based read rules (e.g. "members may list the heroes of their own campaign") work. A rules file without `query` behaves as before.
- `init --main`: follow `main` instead of a release tag; adds the script `bots:update`. A project
  already on `main` stays on it with `init --update`. Contract unchanged.
- `play-bots latest`: on a `#main` pin, installs the newest main into `node_modules` before a run
  (no lock change; offline → keeps the installed copy; `PLAY_BOTS_LATEST=0` skips). `init --main`
  wires it into `pretest`, `prebots` and `prebots:quick`, with a fallback: if the installed copy
  is too old to know `latest`, it installs the newest main; offline, it carries on.

## 1.0.0 — 2026-11-28

First release, lifted out of the Dragonbane Player app into its own package.

- Game-neutral core: seats, play styles, seeded dice and replays, screen map, act / need / find,
  stall and invariant checks, HTML report, modes in parallel.
- A phone each: fakefire, a stand-in Firebase Realtime Database (data quirks, security rules,
  network delay, in-order delivery, offline queue), device-per-seat runs, `sync` findings.
- CLI: `play-bots init | run | drive | doctor | version`. Adapters live in the project
  (`bots/adapters/<game>/`); paths are relative to the project root.
- The AI player's driver with adapter hooks (`drive.route / goRoute / stateLines / verbs`).
- Claude Code plugin (`/play-bots:install`, `/play-bots:port`); `init` installs the playtester
  agent and a project skill.
- `examples/coin-quest`: the smallest complete adapter (solo + a phone each).
- `CLAUDE.md`: the project memory for Claude sessions on any account — decisions, contracts, release process, divergence rules.
