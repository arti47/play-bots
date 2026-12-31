---
name: play-bots
description: How this project's play bots work (play-bots {{VERSION}}, adapter bots/adapters/{{GAME}}) — running them, reading the report, porting or extending the adapter, the AI playtester, the UX bots (is the app easy to use?), and updating play-bots. Use when the user asks about the bots, bot tests, play testing, a bot report, UX / usability / "people get stuck", or a change that touches controls the bots use.
---

# Play bots in this project

- **Run:** `npm run bots:quick` (short, fixed seeds — good for every change) · `npm run bots`
  (full campaigns, fresh seeds) · `npx play-bots run --modes <m> --seed <n>` replays a mode.
  `npx play-bots run --help` lists every option. `npx play-bots doctor` checks the setup.
- **Report:** `bots/reports/latest/index.html` (+ `results.json`, `coverage.json`). Its **Rules
  coverage** matrix lists every rule in the adapter's inventory (`rules`) as checked (and how often it
  ran), not exercised, manual or gap — a clean run only proves the rules it checked. Say so when
  reporting a pass. `npx play-bots mutate` plants the adapter's `mutants` to prove the checks bite.
- **Findings:** `error`, `stall`,
  `rules`, `invariant`, `consistency`, `sync` fail a run; `note` doesn't. For each finding say
  whether it is an app bug or a bot mistake, and fix the right one.
- **Adapter:** `bots/adapters/{{GAME}}/` — `index.js` (modes, seats, session script, invariants),
  `flows.js` (how to do each thing), `referee.js` (rules from the rulebook, not the app's code;
  every check goes through `ctx.verify(bot, ruleId, findings)` with an id from `rules`).
- **Tags:** the bots only tap and read `data-bot="…"` attributes. Keep them when redesigning; add
  one when adding a control the bots need; extend `flows.js` when a new play path appears.
- **Porting / extending:** follow `node_modules/play-bots/README.md` ("Porting to another game").
- **Game tester:** say "quick test" or "full test" — the `game-tester` skill runs the checks in order, writes
  `docs/TEST-REPORT-<date>.md` and never fixes code; `game-tester-checker` rejects unsupported findings. Its memory is
  `.claude/game-tester/`; the shared `docs/PLAY-TOGETHER-AND-LESSONS.md` (coached-game prompt + lessons) gets this app's lessons.
- **AI playtester:** the `solo-rpg-playtester` agent plays a session through `npx play-bots drive`.
- **UX bots:** `npm run bots:ux` (quick personas) · `npm run bots:ux:all` — personas play the
  adapter's `ux.tasks` by visible label and flag dead ends, a result with only ✕, no clear next
  step, jargon, small targets, budgets… Report `bots/reports/ux/index.html`. No `ux` block yet →
  add one (README "UX bots"). The `ux-stranger` agent plays as a newcomer from the screen only
  (`npx play-bots ux drive …`). Fix stuck points in the app, not by loosening the checks; use
  `ux.accept` only for a finding the owner has accepted.
- **Human understanding (1.8.0):** `npm run bots:understand` — does someone who has never played know what to do on every screen? Fixed
  checks, plus two fresh `comprehension-beginner` agents (careful, hurried) who read `understand pack`'s folder or play a whole game
  (`understand play`). Run both beginners on every **changed** screen before a release. Never tell them what changed or what is true.
  Show the owner the list (`understand mark`) and let them pick; fix the app's words, not the checks. When a real person gets
  confused, add that screen with `was` (the revision) and `said` (their words) to `adapter.understand.screens`.
- **Functionality checks:** `npm run bots:explore` (a bot taps around at random and maps every
  screen: page errors, dead ends, unreached screens) · `npm run bots:health` (old saves in
  `bots/saves/`, a new version mid-game, many sessions, speed + offline) · `npx play-bots run
  --chaos` (phone-each: hold-ups, clocks off, offline phones, a stranger probing the security
  rules). Failures are replayed with pictures (flaky or real); real ones are saved to
  `bots/regressions.json` and replayed by quick runs. Commit `bots/saves/`,
  `bots/regressions.json`, `bots/history/`.
- **Rules checks:** `npm run bots:rules` — dice fairness through the Roll button, the rulebook's
  worked examples and edge values with set dice (the adapter's `rulebook.setDice` hook), random
  characters checked against the rules, planted changes to the data numbers. Write the checks from
  the rulebook, not from the app's code; cite the page in `adapter.rules`.
- **UX, stage 4 (1.7.0):** the UX run also does each task three times (learning curve — tasks
  may branch on `u.attempt`), interrupts tasks part-way (reload, a week away, a call, rotate,
  offline — saved data must survive), and has `keyboard` and `voice` personas (in `--personas all`).
  List the rulebook's own words in `ux.terms`. `npm run bots:trends` shows every check's numbers over
  time from `bots/history/` (commit it).
- **UI checks:** `npm run bots:ui` — a picture of every screen in `adapter.ui.screens` (light and
  dark, phone and desktop) compared with `bots/approved/ui/` (commit it); a new or changed look
  fails until someone looks at the report and runs `npx play-bots ui --approve [screen]` — never
  approve a change nobody looked at. Also odd screens (320 px, on its side, tablet, 200% text),
  every word 40% longer, and consistency across screens. When a screen is added to the app, add it
  to `ui.screens`.
- **Update play-bots:** `npx --yes github:arti47/play-bots init --update` (moves the version pin
  to the latest release and refreshes the agent and this skill; your adapter is never touched),
  then `npm install` and `npm run bots:quick`. A project on play-bots' `main` (pin ends in `#main`)
  takes the newest main by itself before every `npm test` / bot run (`play-bots latest`);
  `npm run bots:update` also moves the lock file's commit; `init --update` keeps it on main.
