# play-bots — project memory for Claude

Bots that play a tabletop-RPG **web app** through its real screens and report where play breaks,
where a rule was applied wrong, and where two views of the same thing disagree. One game-neutral
engine in this repository; each game project adds a small **adapter**.

> **This file is the canonical memory of the project.** Claude sessions on any account start with
> nothing but this repository, so everything a session needs to continue the work without drifting
> is written here: decisions and why, the contracts other projects depend on, how to release, and
> the rules that keep the projects in step.
>
> **Every change to code, templates, skills or the plugin MUST update this file in the same commit**
> (the contracts in §5–§9, the file map in §4, the decisions in §3, known limits in §13) **and add a
> `CHANGELOG.md` entry.** A change with a stale `CLAUDE.md` is incomplete.

---

## 0. Attached to another project's session? Install play-bots there

If this repository was added to a session whose main project is a **different game app**, and the
owner asks to install the play bots (or just added this repo with no other instruction), do this
**in the game project's folder, not here**:

1. Check it is a web app the bots can open: an `index.html`, or a build step that produces one.
   Note the build output folder for `appRoot`, and say if there is a login wall.
2. Run `npx --yes github:arti47/play-bots init`. If `npm install` fails because the pinned tag is
   missing, tell the owner the release tag needs creating (§10 step 6); don't pin to anything else.
3. Run `npx play-bots doctor`, then `npm run bots:quick`, and summarise the report
   (`bots/reports/latest/index.html`).
4. Add one line to that project's `CLAUDE.md`: *"The play bots come from `arti47/play-bots`
   (engine changes go there, never here); only `bots/adapters/<game>/` lives in this repo."*
5. Add the project to §12 (Consumers) **in this repo** and push it, following §1's git rule.
6. Offer the next step: porting the bots to that game. Follow `skills/port/SKILL.md`, and ask the
   design questions one at a time.

Never copy `core/` or `lib/` into the game project (§10).

## 0b. A project already has play-bots and asks for the UX bots (1.3.0+)

Message the owner can paste into that project's session: *"play-bots 1.3.1 adds UX bots. Upgrade
play-bots and turn them on for this game."* Then, in that project:

1. **Upgrade.** Pin ends in `#main`: nothing to do (`play-bots latest` runs before every test /
   bot run); or `npm run bots:update` to move the lock. Pinned to a tag: `npx --yes
   github:arti47/play-bots init --update && npm install` (needs the `v1.3.1` tag — §10 step 6).
   `init --update` adds the `bots:ux` / `bots:ux:all` scripts, the `ux-stranger` agent and the
   `.gitignore` line, and refreshes the project skill. The adapter is never touched.
2. **Activate.** Add a `ux` block to the adapter (§6.2): the 4–8 things a newcomer does, each by
   visible label with a budget — first launch to first roll **and carrying on after it**, a
   fight turn, a rest, ending a session, writing in the story — plus the game's jargon with plain
   words, CSS for results / nav / help / dialogs, and `firstLaunch: true` if the adapter's
   `initScript` skips the app's first-run screens. `npx play-bots doctor` shows the task count.
3. **Run.** `npm run bots:ux` (quick) → read `bots/reports/ux/index.html` → `npm run bots:ux:all`.
   Each fail is an app problem to fix (with the owner, if it changes behaviour) or a task-script
   mistake. Don't loosen a check to pass; `ux.accept` only for what the owner accepts.
4. **Optional:** the `ux-stranger` agent (a newcomer playing from the screen only), and
   `npx play-bots ux install-stuck` for human testers.

## 0c. A project asks for the game tester (1.9.0+)

Message the owner can paste: *"Add the play-bots game tester to this app and run a quick test."* Then:
1. Pin on `#main`: `npm run bots:update`; on a tag: needs the `v1.9.0` tag (§10 step 6). Then
   `npx play-bots init --update --no-install` — it adds the tester skill, the checker, `.claude/game-tester/`
   and the two `docs/` files (only those missing; the adapter is untouched). `git add -f .claude/…` if ignored.
2. Fill in the project's rulebook source in its `CLAUDE.md` if missing (the tester's source order needs it).
3. Say "quick test". The first report is the baseline; the owner picks fixes from it.
4. New lesson patterns found there: add them to `templates/docs/PLAY-TOGETHER-AND-LESSONS.md` here (with the owner's OK).

---

## 1. Working with the owner

These standing preferences come from the owner. Follow them unless the owner says otherwise in the
conversation.

- **Replies:** terse and technical.
- **Progress:** report it as percentages only (5%, 10%, … 100%), not a narration of every step.
- **Design decisions:** ask questions **one at a time** (AskUserQuestion), with a recommended
  option first.
- **Git:** always **merge to `main` and push** when a change is done. Then release (§10) if the
  change should reach the game projects.
- **Faithfulness:** a bot never decides a game rule. Referees are written from the rulebook, not
  from the app's code. The engine never changes how the app under test behaves.
- **Privacy:** no secrets or personal details in commits, the plugin or reports.

---

## 2. What it is (one paragraph each)

**The bots.** Scripted bots sit at a table — solo, or 2–4 players with a GM bot or GM-less (an
oracle takes the GM's place) — and play whole campaigns: sessions → scenes → beats → fights → end
of session. They use only taps and reads through invisible `data-bot` tags in the app. After every
action they check:
- page errors and controls the game needed but the screen didn't offer;
- the rules, re-worked by a referee from what the screen shows;
- invariants and consistency between views.

Runs are seeded and replayable. An HTML report holds every finding with a screenshot, the story
the bots wrote, and the timeline.

**A phone each.** For apps on the Firebase Realtime Database, an adapter can give each seat its
own browser tab with its own storage, like separate phones. The tabs sync through **fakefire**, a
stand-in Firebase served in place of the SDK. It enforces the app's own `database.rules.json`
and reproduces Firebase's data quirks and network delay, and it can drop a phone offline.
Phones are compared after the network goes quiet.

**The AI player.** A Claude Code subagent (`solo-rpg-playtester`, installed into each project by
`init`) plays a session through the driver (`play-bots drive …`), pressing controls by their visible
label. It reports what a person would find confusing — what scripted bots can't judge.

**The game tester (1.9.0).** A skill (`game-tester`: "quick test" / "full test") that runs every
check in a fixed order, plays a session with the AI player, asks each shared lesson's check question
from the screen, and writes one report — never fixing code; a read-only `game-tester-checker` agent
rejects findings without evidence. The shared `PLAY-TOGETHER-AND-LESSONS.md` (in `templates/docs/`: the coached-game prompt
at the top, the lessons at the bottom) is where lessons from one app travel to the next: init copies it into a project once, the tester merges
newer patterns in, and new patterns come back here with the owner's OK. First built and piloted in
dragonbane-player (2026-12-30), whose run found end-state bugs no bot had reached.

**Functionality checks (1.4.0).** `play-bots explore` taps around at random and maps every screen
(page errors, dead ends, unreached screens). `play-bots health` checks that old saves still open, a
new version mid-game loses nothing, many sessions don't keep growing, and the first load and
offline work. `run --chaos` adds hold-ups, wrong clocks, phones dropping offline and a stranger
probing the security rules. Every failing mode is replayed with pictures (flaky or real), and real
failures are saved as regression tests that quick runs replay.

**Rules checks (1.5.0).** `play-bots rules` checks the game against its rulebook through the
screen: dice fairness over many real rolls, the book's worked examples and edge values with set
dice, random characters checked against the rules, and planted changes to the game's data numbers.

**UI checks (1.6.0).** `play-bots ui` keeps an approved picture of every screen the adapter lists
(light and dark, phone and desktop), committed in the game's repo; a new or changed look fails until
`play-bots ui --approve`. The same screens are checked on odd screens (small phone, on its side,
tablet, largest text), with every word 40% longer, and for consistency across screens (fonts, text
sizes, the same button looking different, the main button, nearly identical colours).

**UX, stage 4 (1.7.0).** The UX bots also measure the **learning curve** (the newbie does each
task three times on the same device), **recovery from interruptions** (a reload, a week away, a
phone call, turning the phone, losing the connection — part-way through a task, then carrying on;
saved data must survive), a **keyboard-only** and a **voice-control** player, and the **rulebook's
own words** (`ux.terms`). **Trends:** every check command adds a line of numbers to
`bots/history/<part>.json` (committed); `play-bots trends` draws them on one page and each run says
what got worse since the last.

**Human understanding (1.8.0).** `play-bots understand` asks whether a person who has never played knows what to do on every
screen: fixed checks a program can make without understanding the words, and two AI beginners (`careful`, `hurried`) who answer
ten questions per screen or play a whole game. Wrong, unsure or needing help = a problem; the result is one list, worst first,
and the owner picks what to fix.

**Install / update.** `npx --yes github:arti47/play-bots init` sets up any project. A Claude Code
plugin in this repo gives `/play-bots:install` and `/play-bots:port` in every project.

---

## 3. Decisions (and why) — do not re-litigate without the owner

Agreed with the owner in Q&A on 2026-11-28 (in the Dragonbane Player project, where the bots
were first built), then when the bots were lifted into this repo.

| Topic | Decision |
|---|---|
| What the bots report | One report covering where play breaks (stalls, errors), rules mismatches, and consistency/sync. |
| Bot brain | Hybrid: scripted bots on every push; an AI player (Claude subagent) on request. |
| Modes | Solo, and each group size 2–4 both **with a GM bot** and **GM-less** (oracle). |
| Devices | Pass-and-play on one device first; then **a phone each** (tab per seat). |
| Sync backend for a phone each | A **local stand-in for Firebase** (fakefire) — not the Firebase emulator, not a test project. Reason: no Java/firebase-tools, nothing to set up, portable to other apps. |
| Run length | Campaign-length runs (several sessions, characters carried over). |
| Play styles | Four set styles: Fighter · Caster · Cautious · Chaos. |
| Rules check | A referee (re-works results from the screen) + invariants. |
| How bots touch the app | Taps and reads only, through a **screen map** of test tags (`data-bot`); never call app code. |
| Report | HTML page + pass/fail exit code. |
| Schedule | A quick set per push (fixed seeds); full runs on demand (fresh seeds, replay with `--seed` / `--base`). |
| AI player | The Claude Code subagent, upgraded to seat a table. |
| Port targets | Other Free League games, D&D 5e / d20 games, narrative games (PbtA, FitD) — all the owner's own web apps built like the first one. |
| Characters | Mixed by seat (wizard-built / pre-made / quick). |
| Where it lives | **One place:** this public repo, `arti47/play-bots`. Projects install it as a **GitHub dev dependency** — no npm publishing. Default: **pinned to a release tag**. A project may instead **follow `main`** (`init --main`, script `bots:update`): the owner chose this for dragonbane-player on 2026-11-28. |
| Install command | **Both:** a terminal command (`npx --yes github:arti47/play-bots init`) and a **Claude Code plugin** (`/play-bots:install`, `/play-bots:port`). |
| Visibility | Public repository. |
| Functionality / rules / UI / UX upgrade (2026-12-13) | Owner picked **all 24** proposed checks, delivered in four stages, each a release then turned on for Dragonbane: **1 functionality** (explore, old saves, update mid-game, long sessions, harder sync, speed, bugs → tests, flaky re-run, replays) — done in 1.4.0; **2 rules** (rules table with pages, dice fairness, random-state testing, rulebook examples, edge values, data mutants); **3 UI** (approved screenshots, longer-text stress, consistency, odd screens); **4 UX** (learning curve, interruption recovery, keyboard/voice, rulebook words, trends). **Trend history and approved screenshots are committed in each game's repo** (`bots/history/`, `bots/saves/`, `bots/regressions.json`), not kept only on the machine. A flaky failure (passes on replay) is reported, not failed. Stage 2 (1.5.0): **the bots still play through the screen; each game adds one dice hook** (`rulebook.setDice`, sets the next dice) for worked examples and edge values; dice fairness runs on demand through the Roll button (not on every test). **Sources are cited by chapter now, pages later** (when the rulebook can be checked); the coverage report lists rules without a page. Stage 4 (1.7.0): learning curve = **the newbie persona does each task three times** (budgets count the first); interruptions = five kinds at the half-way tap of the first two tasks (`ux.interruptTasks`); keyboard and voice are personas (in `all`, not the quick set); rulebook words come from the adapter (`ux.terms`), never guessed; **history lines only from runs someone chose** (not the quick gate in `npm test`, not `--only` / `--screens` / `--tasks` / `--seed` / replays). Stage 3 (1.6.0): **a new or changed picture fails until approved with a command** (`play-bots ui --approve [screen]`), after looking at approved | now | difference in the report; approved pictures live in `bots/approved/ui/` (committed); layout and consistency findings warn or note, never fail (except sideways scroll). |
| Human understanding (2026-12-24) | Came from the owner's own test play of `litm-tracker`: the UX bots said “ease 100/100” while the owner got stuck on almost every card, because the bots were told which button to press. Owner's choices, one question at a time: **fixed checks and AI**; **two beginners**, careful and hurried; **a full game and every other part**; **wrong or unsure** counts as a fail, and so does **needing the help**; **list them, the owner chooses** what to fix; **changed screens every release**, the whole app on request; it must first **find again what confused a real person** on the old versions (`was` / `said`). Then: put it here so every game gets it. |
| Licence | **None, by the owner's choice** (2026-11-28). The repo is public for easy installs; it is for the owner's own projects. Do not add a licence unless the owner asks. |

---

## 4. File map

| Path | What it is |
|---|---|
| `package.json` | name `play-bots`, `version` (the release), `bin.play-bots`, `main: core/index.js`, dependency `playwright-core`, `files` list (what installs into projects). **No `exports` field** — projects deep-require `play-bots/core/...` and `play-bots/lib/...`. |
| `bin/play-bots.js` | CLI dispatcher: `init`, `run`, `explore`, `health`, `rules`, `drive`, `ux`, `mutate`, `latest`, `doctor`, `version`, help. |
| `lib/explore.js` | `play-bots explore` (§6.3): random walks over the real screen, the screen map (fewest taps), findings, `--regressions`. Exports `main`, `walk`, `depths`. |
| `lib/health.js` | `play-bots health` (§6.3): saves (+ `health save`), update mid-game, soak, speed + offline; history. Exports `main`, `lost`. |
| `lib/rules.js` | `play-bots rules` (§6.4): dice fairness (`fit` χ², `rate` z-test), cases with set dice, random states, data mutants (`dataMutants`). Exports `main`, `fit`, `rate`, `chiCrit`, `dataMutants`. |
| `lib/regress.js` | `bots/regressions.json`: `load`, `add(root, "run" \| "explore", entry)`, `forget(root, id)`. |
| `lib/page.js` | Shared HTML bits for the explore / health reports (`frame`, `card`, `trail`). |
| `lib/ux.js` | `play-bots ux` (§6.2): personas play `ux.tasks`, per-tap checks, budgets, interruptions, undo, update check, axe, baselines, A/B, `replay` / `--shrink`, `stuck`, `install-stuck`, `compare`. Exports `main`, `playTask`. |
| `lib/ux-report.js` | The UX report (HTML + `results.json`) and `bots/reports/ux-history.json` (ease trend). |
| `lib/ux-drive.js` | `play-bots ux drive`: the AI stranger's screen-only driver — a small daemon (`bots/.ux-drive/server.json`) the CLI talks to; sessions saved to `bots/reports/ux-ai/`. |
| `core/ux/observe.js` | Page script `window.__ux`: what a person sees (controls with prominence / primary / close / nav / help, dialog, words, reading grade, contrast, cut-off, overflow), `hash`, `settle`, `find`, `numbered`, `tapAt`, a tap log. Reads only the screen, never test tags. |
| `core/ux/checks.js` | The finding kinds (fail / warn / note), `checkScreen(snap, persona, ux, ctx)`, `ease()`. |
| `core/ux/personas.js` | The 21 personas (viewport, text size, filters, level, check strictness, behaviour, brief) and `pick()`. |
| `templates/agent/ux-stranger.md` | The AI stranger subagent `init` installs. |
| `templates/stuck/stuck-button.js` | The dev-only "I'm stuck" button (`ux install-stuck`). |
| `lib/project.js` | Finds the project root (nearest `package.json`), lists/loads adapters (`bots/adapters/<game>/index.js`), resolves `appRoot`. |
| `lib/run.js` | `play-bots run` — modes, seeds, options, serve the app, `runAll`, write the report. Exports `main(argv)`. |
| `lib/drive.js` | `play-bots drive` — the AI player's one-beat-at-a-time driver, with adapter hooks. Exports `main(argv, {root})`. |
| `lib/init.js` | `play-bots init` — set up / update a project (§9). |
| `lib/latest.js` | `play-bots latest` — on a `#main` pin, install the newest main into `node_modules` (`--no-save`) before a test or bot run; no network → keep the installed copy; `PLAY_BOTS_LATEST=0` skips. Exports `main(argv, {root})`. |
| `core/index.js` | Library exports (`runAll`, `Screen`, `fakefire`, `report`, `run/drive/init` …). |
| `core/env.js` | Static server (routes `/__fakefire/*` to the hubs; `override(path, fn)` rewrites one file as it is sent — the UX update check's "new version"; text is gzip-compressed when the browser asks, as real hosting does, so `health` speed measures what a player downloads), Chromium resolution (`CHROMIUM_BIN` → Playwright's → any `chromium-*/chrome-linux{,64}/chrome` under `PLAYWRIGHT_BROWSERS_PATH` or `/opt/pw-browsers`), seeded `Math.random` for pages. |
| `core/runner.js` | Devices, seats, styles, `makeContext` (the ctx API, §6), `runMode`, `runAll`, finding types. |
| `core/screen.js` | `Screen`: tap / type / check / choose / read / all / has / count / waitFor / closeDialogs / toasts / shot through the screen map. |
| `core/styles.js` | The four play styles: intent weights, push chance, rest threshold, chaos rate. |
| `core/rng.js` | The bots' own seeded randomness (kept apart from the app's dice). |
| `core/report.js` | HTML report + terminal summary + `results.json` (+ `coverage.json` and the rules matrix). |
| `core/coverage.js` | Rules coverage (§6.1): validate the inventory, summarise `ctx.verify` hits into exercised / not exercised / manual / gap. |
| `lib/mutate.js` | `play-bots mutate` (§6.1): plant each adapter mutant in the served file, play, report caught / missed / stale. |
| `core/fakefire/tree.js` | Firebase data model, shared by server and browser (§8). |
| `core/fakefire/rules.js` | Evaluates a `database.rules.json` (§8). |
| `core/fakefire/hub.js` | The stand-in server: SSE + POST, per-device in-order delivery, network delay, denials log, `idle()`. |
| `core/fakefire/client.js` | The SDK stand-in (v8/compat API) served in place of `firebase-*-compat.js`; also sets `window.__fakefireSDK`. |
| `core/fakefire/modular.js` | The v9+ modular SDK stand-in: `modularKind(url)` tells `firebase-app.js` / `-auth.js` / `-database.js` / other files apart, and `moduleFor(kind, shim)` builds an ES module per file (the guarded compat stand-in + that file's modular exports as thin wrappers). |
| `core/fakefire/index.js` | `createHub`, `install(page, hub)`, `settle(hub, pages)`, `setOnline(page, on)`. |
| `templates/adapter/` | Starter adapter `init` writes (`index.js`, `flows.js` with a "wanderer", `referee.js`). Placeholders `{{GAME}}`, `{{NAME}}`. |
| `templates/agent/solo-rpg-playtester.md` | The AI playtester subagent `init` installs into `.claude/agents/`. |
| `templates/skill/SKILL.md` | The project skill `init` installs into `.claude/skills/play-bots/` (`{{GAME}}`, `{{VERSION}}`). |
| `.claude-plugin/plugin.json`, `marketplace.json`, `icon.png` | Claude Code plugin + marketplace (this repo is both). Validate with `claude plugin validate .`. |
| `skills/install/SKILL.md`, `skills/port/SKILL.md` | Plugin skills → `/play-bots:install`, `/play-bots:port`. |
| `examples/coin-quest/` | A tiny demo game + the smallest complete adapter (solo + a phone each, referee, invariant, drive hooks). Used by the self-test. |
| `test/run.js` | Self-test (`npm test`, §11). |
| `test/rulescheck.js` | The rules checks' self-test (statistics, the demo's rulebook block, planted rules bugs), called from `run.js`. |
| `lib/ui.js` | `play-bots ui` (1.6.0): approved pictures + `--approve`, odd screens, longer text, consistency; diffs pictures in the browser (no image library). |
| `lib/understand.js` | `play-bots understand` (1.8.0, §6.6): scan, `pack`, `mark`, `report`, `play` (a small daemon per session). Exports `main`, `appAt` (the app at a git revision, unpacked to the temp folder). |
| `core/ux/understand.js` | `{ SCRIPT, KIND }`: page script `window.__und` (`text`, `boxes`, `check`) and what each finding means. |
| `templates/tester/SKILL.md` | The game tester skill `init` installs into `.claude/skills/game-tester/` (`{{GAME}}`, `{{VERSION}}`; refreshed by `--update`). |
| `templates/tester/LESSONS.md`, `STATE.md`, `RUNLOG.md`, `CASES.md` | The tester's memory, written once into `.claude/game-tester/` and never overwritten (the project's own). |
| `templates/agent/game-tester-checker.md` | The read-only checker subagent `init` installs. |
| `templates/docs/PLAY-TOGETHER-AND-LESSONS.md` | **The canonical travelling file** (owner's choice: one file): the coached-game prompt (v4) at the top, *The lessons* (patterns + per-app logs) at the bottom. New patterns from any app are added here. |
| `templates/docs/game-app-testing-guide.md` | The 84-check testing guide; copied into `docs/` if missing. |
| `templates/agent/comprehension-beginner.md`, `comprehension-marker.md` | The AI beginner (reads screens or plays) and the marker; installed by `init`. |
| `test/understand.js` | The understanding checks' self-test, called from `run.js`. |
| `lib/trends.js` | `play-bots trends` (1.7.0) + `record()` / `worse()` used by run, explore, rules, ui, ux, health: a line of numbers per run in `bots/history/<part>.json`, what got worse. |
| `test/uxmore.js` | Stage-4 UX self-test (learning curve, interruptions, keyboard, voice, rulebook words, trends), called from `run.js`. |
| `lib/verbs.js` | The `u` verbs rules and ui checks share (`makeU`). |
| `core/ux/layout.js` | Page script `window.__layout`: `problems()` (overflow, off-screen, sticking out of a panel, cut text, overlaps by layer, fixed bars), `lengthen()`, `looks()`, `show()` / `unshow()` (red outline for pictures). |
| `test/uicheck.js` | The UI checks' self-test (12 checks on a fixture app), called from `run.js`. |
| `test/functional.js` | The functionality checks' self-test (explore, health, chaos, re-run / regressions), called from `run.js`. |
| `README.md` | User-facing: install, run, phone each, porting, AI player. Keep it in step with this file. |
| `CHANGELOG.md` | One entry per release. |

---

## 5. Project layout the engine expects (in a game project)

```
<root>/                         nearest folder with package.json (or --root)
  package.json                  devDependencies.play-bots = "github:arti47/play-bots#vX.Y.Z"; scripts bots / bots:quick
  bots/adapters/<game>/index.js the adapter (+ flows.js, referee.js, any others it requires)
  bots/reports/latest/          report (gitignored)
  bots/.drive/                  driver state (gitignored)
  .claude/agents/solo-rpg-playtester.md, .claude/skills/play-bots/SKILL.md   (from init)
  .claude/skills/game-tester/SKILL.md, .claude/agents/game-tester-checker.md, .claude/game-tester/*   (from init, 1.9.0)
  docs/PLAY-TOGETHER-AND-LESSONS.md, docs/game-app-testing-guide.md   (from init if missing)
```
Paths an adapter gives (`appRoot`, `network(mode).rulesFile`) are **relative to `<root>`**.
Several adapters in one project → `--game <name>` (or `BOTS_GAME` for drive).

---

## 6. The adapter contract (stable API — see §10 before changing)

`bots/adapters/<game>/index.js` exports:

| Field | Required | Meaning |
|---|---|---|
| `name` | ✓ | Display name. |
| `appRoot` | | Folder to serve, relative to the project root (default `.`). |
| `entry` | | Page to open (default `/index.html`). |
| `viewport` | | Default `{390×844}`. |
| `blockRoutes` | | URL globs aborted on **one-device** runs (e.g. `**/firebasejs/**`). Ignored on networked modes. |
| `modes` | ✓ | Mode names. Seeds derive from a mode's **index** in this list (`base + index × 7919`) — **append new modes at the end** or old seeds change. |
| `quickModes` | | What `run --quick` plays (default: all modes). |
| `quick`, `full` | ✓ | Option objects your session script reads (`sessions` is used by the runner). |
| `modeLabel(mode)` | | Report label. |
| `seats(mode)` | ✓ | `[{ role: "player" \| "gm", seat, device? }]`; `device` = index into `network(mode).devices`. |
| `network(mode)` | | `null`, or `{ devices: [names], rulesFile, sdk = "**/firebasejs/**", latency = [30, 90] }` → a phone each. |
| `initScript(mode)` | | Script string run before the app boots on every page (settings, skip tutorials). Guard it to run once (e.g. a `bots.init` flag). |
| `screenMap` | | Core names → your tags. A value is a tag name, `{ tag }` or `{ css }`. The core uses `dialog-close`; it also reads `toast`. |
| `styleHints` | | Per style, game leanings your flows read (professions, stat order…). |
| `setup(ctx)` | ✓ | Seat the table, make characters. |
| `playSession(ctx, i)` | ✓ | One session; called `opts.sessions` times. `ctx.mem.session` = i + 1. |
| `finish(ctx)`, `story(ctx)` | | After the run; `story` → `[{ kind, text, mech? }]` for the report. |
| `invariants(ctx)` | | `[{ type?, message, detail? }]`, run after **every** action on the acting device. |
| `drive` | | Driver hooks (§7). |
| `rules` | | The **rules inventory** (§6.1): `[{ id, rule, cite?, status: "checked" \| "manual" \| "gap", why? }]`, one entry per rule the rulebook defines. Without it the report says coverage is unknown. |
| `mutants` | | Planted bugs for `play-bots mutate` (§6.1): `[{ id, rule, file, find, replace, modes? }]`. |
| `explore` | | §6.3: `{ avoid: [regex], screens: [names], maxTaps, slowMs, text: [strings], accept: [{ kind, screen? }] }`. |
| `health` | | §6.3: `{ mode, sessions, saves: dir, check: pageFnSource → [problems], updateAtStep, update: { sw }, budgets: { loadMs, bytes, requests, storageBytes } }`. |
| `rulebook` | | §6.4: `{ mode, setDice: pageFnSource(list), setup(u), dice: [...], cases: [...], random: [...], data: [...] }`. |
| `understand` | | §6.6: `{ screens, setup, sel, known, talk, ideasText, extra, dice, hint, accept, tapWait }`. Without `screens`, `ui.screens` is used. |
| `regressionsInQuick` | | How many saved regressions a quick run replays (default 5, newest). |
| `network(mode).public` | | Regexes of data paths meant to be open to anyone signed in (the `--chaos` stranger skips them). |

**Tags in the app:** `data-bot="name"` on every control a player uses and every number a referee
needs; readings as `data-bot-*` attributes on the same element (`Screen.read` returns them
camel-free: `data-bot-hpmax` → `hpmax`). Name by meaning (`roll-go`, `hero-vitals`), not looks.
Tags must never change what players see or how the app behaves.

### The ctx API (what flows use)

`ctx.act(bot, label, fn)` runs one action on **that bot's device**. It passes a view `c` to
`fn(c)`, catches throws as stalls, then runs the after-action checks: page errors on all devices,
hub denials, invariants and the write-storm check.

**Taps, reads and findings:**
- `ctx.need(bot, name, opts, why)` taps a control the game needs; if it's missing or disabled, that's a stall.
- `ctx.find(type, message, detail, bot)` reports a finding. Findings are de-duplicated by
  `type|message`, counted, and get a screenshot (up to 40 per mode).
- `ctx.verify(bot, ruleId, findings)` reports a **referee check** for one inventory rule: it counts
  that the check ran (rules coverage) and reports its findings (`type` defaults to `rules`), tagged
  with the rule id. Returns true when there were none. Use it for every rules check.
- `ctx.log(bot, text)`
- `ctx.screen.*`, `ctx.page`

**Randomness and choices:**
- `ctx.rng` is the bots' randomness; on a networked mode a view's rng is that bot's own stream.
- `ctx.intent(bot, available)` picks an intent weighted by the bot's style.
- `ctx.style(bot)`

**Memory:**
- `ctx.mem` is per device, inheriting a shared root.
- `ctx.mem.stats` is shared and goes to the report.
- `bot.mem` is per bot.

**Phone-each runs:**
- `ctx.on(bot)` is the view on that bot's device.
- `ctx.settle(timeout)` waits until the hub and every device are quiet: no write or delivery in
  flight, and no new write for `opts.quietMs` (default 900 ms), up to 15 s.
- `ctx.setOnline(on)`, `ctx.devices`, `ctx.networked`, `ctx.hub`

**Finding types:**
- These fail a run: `error`, `stall`, `rules`, `invariant`, `consistency`, `sync`.
- `note` doesn't.

### Run options (`play-bots run`)

| Option | Effect |
|---|---|
| `--quick` | Fixed base seed 1000; the adapter's `quick` opts; `quickModes`. |
| `--modes a,b` | Only these modes. |
| `--seed N` | Pins every mode to that seed. |
| `--base N` | Replays a whole run. |
| `--sessions N` | Campaign length. |
| `--game <name>` | Picks an adapter when the project has several. |
| `--parallel N` | Default 4 for quick runs, 2 for full runs. |
| `--tabs` | Only the networked modes. |
| `--latency a,b` | Network delay for the phone-each modes, in ms. |
| `--no-offline` | Sets `opts.offline = false`; the adapter decides what that means. |
| `--out dir` | Where the report goes. |
| `--quiet` | Less output. |
| `--root dir` | The project folder. |
| `--chaos [parts]` | Phone-each modes: `spikes` (a message now and then held up 0.8–3 s, order kept), `clocks` (devices' `Date` off by 0, +95 s, −47 s, +1 h, −10 min), `offline` (a phone drops off for 2–5 actions, only once `ctx.mem.session` is set — joining needs the network; `settle` brings everyone back), `stranger` (probe at the end). Default all. |
| `--regressions` | Replay only the saved `run` regressions (each with its own seed and opts). |
| `--no-regressions` | A quick run skips the saved regressions. |
| `--no-rerun` | Don't replay a failing mode. |
| `--forget <id>` | Remove a saved regression. |
| `--strict-coverage` | Also fails when a `checked` rule's check never ran, a `ctx.verify` id is missing from the inventory, the inventory is invalid, or there is none. |

Exit codes: 0 when everything is clean, 1 when a mode failed (or coverage, with `--strict-coverage`), 2 on bad input or a crash.

### 6.1 Rules coverage and mutants (since 1.2.0)

**Why:** a referee only checks what its author wrote, and only for the actions the bots take. A
clean run used to look like "the rules are right" when it meant "the checks that exist found
nothing". Coverage makes the difference visible; mutants prove the checks bite.

- **The inventory is written from the rulebook**, not from the referee: one entry per number,
  table and procedure, with a citation. `checked` = a `ctx.verify` check exists for it; `manual` =
  can't be checked automatically (GM judgement, flavour) — say why; `gap` = not checked yet — say why.
  `core/coverage.js` validates it (unique ids, a `rule`, a known status, a `why` for manual/gap).
- **A run counts** `ctx.verify` calls per rule id (`result.coverage`). The summary sorts the
  inventory into: checked and exercised (ran ≥ 1×), **checked but not exercised** (no bot did the
  thing — not proof of anything), manual, gaps; plus verify ids missing from the inventory.
  Terminal line, an HTML matrix at the top of the report, `coverage.json`.
- **Mutants** (`play-bots mutate`, `lib/mutate.js`): for each, the runner routes `file` (as the
  browser requests it) and serves it with `find` replaced by `replace` — the file on disk is never
  touched. Played on the mutant's `modes` (default `quickModes`) with quick opts and fixed seeds.
  **caught** = a `rules` / `invariant` / `consistency` finding (best: one tagged with the mutant's
  rule); **missed** = none (a weak or unreached check); **stale** = `find` not in the file any more.
  Report `bots/reports/mutants/`; exit 1 on any missed or stale.
- `play-bots doctor` shows the inventory counts and mutants, or warns that there are none.

### 6.2 The UX bots (since 1.3.0) — `adapter.ux`

**Why:** the owner got stuck after every roll — the result showed in a dialog whose only control
was ✕, in numbers, with no next step. Rules bots can't see that; the UX bots measure what a person
sees, game-neutrally, so every consumer gets the same checks.

All optional. `tasks` is the only thing needed to run.
- `tasks: [{ id, goal, budget: { taps, seconds }, run: async (u) => … }]` — by **visible label**
  (`u.tap("Roll", { result: true })` marks the next screen as "after a result"), `u.type`,
  `u.choose`, `u.sees(label)` (branch on what is on screen), `u.expect(textOrCss, why)` (no-feedback if it never appears), `u.look`, `u.wait`,
  `u.eval`, `u.note`. A control that can't be found = `stall` (fail).
- Screen config (CSS): `nav`, `help`, `explained` (words the screen explains), `result`, `dialog`,
  `screen`; `route` (a page-function string naming the screen; else `drive.route`).
- `jargon: [{ word, plain }]`, `ends: [regex]` (screens allowed to be dead ends), `eyeOk: [regex]`,
  `accept: [{ kind, screen? }]` (accepted findings), `storageBudget`, `slowMs`.
- `firstLaunch: true` — the adapter's own `initScript` (which usually skips the app's first-run
  screens for the play bots) is **not** applied: every UX task starts as a first launch.
- `level(personaLevel)` → init script mapping "new" / "some" / "veteran" to the app's help level;
  `initScript`; `variants: { a: script, b: script }` for A/B.
- `undo: [{ id, what, mistake: async (u), undo: [labels] }]`; `update: { sw, prompt }` (the new
  version is served by the static server's `override`, since 1.3.2 — Chromium's service-worker update
  fetch never passes through a browser route, so the 1.3.0–1.3.1 routed check could not pass);
  `screens: [names]` (unvisited ones are noted); `quiz: [{ q, answer: pageFnSource }]`;
  `strangerGoals: [text]`.

**Stage 4 (1.7.0):**
- **Learning curve:** the `newbie` persona plays every task `attempts: 3` times in one context, the
  app reopened (`goto` entry, storage kept) in between; `u.attempt` (1, 2, 3) lets a task skip what
  only happens once (Dragonbane: the first-run questions). `metrics.attempts[]` = taps, seconds,
  help, done. Budgets and help-needed count attempt 1. `not-easier` (warn) = the last attempt took
  more taps than the first; `still-needs-help` (warn); a stall on attempt ≥ 2 becomes
  `repeat-stall` (warn: "the same steps didn't work the second time"). `--no-learn`.
- **Interruptions** (replaced the 1.3 check): the `parent-child` persona plays the first
  `ux.interruptTasks` (2) tasks once per kind — `reload`, `week-later` (clock +7 days, reload),
  `call` (page hidden → shown), `rotate`, `offline` (1.5 s) — at half the newbie's taps for that task.
  Saved data compared before/after (`lost-work`, fail); no heading and no primary after it
  (`lost-place`); the task carries on — a missing control right after it is `lost-place`, an
  unfinished task otherwise `not-recovered` (warn). Report: before → after, next step, data kept, carried on.
- **Keyboard** persona (`keyboard: true`, 1280×800): every tap is Tab (or Shift+Tab, whichever is
  shorter) until the control has focus, arrow keys inside a tab list / radio group / menu / list
  box, then Enter (Space on a checkbox). `not-keyboard` (fail, then clicked so the task goes on),
  `far-by-keyboard` (> `ux.maxTabs` 25), `no-focus-ring` (the control and its first insides look the
  same focused). A control redrawn meanwhile, or covered (a notice), is found again by its label.
  Arrow keys only for roving focus (the control is out of the Tab order); a toolbar whose buttons are
  each tabbable is walked with Tab. 200 presses each way before `not-keyboard`.
- Tapping the tab you're already on (`aria-current` / `aria-selected`) is never a dead tap. After the
  chaos persona typed blank text, `expect` is skipped (the app rightly did nothing).
- **Voice** persona (`checks.voice`): `label-not-in-name` — a control with an `aria-label` whose
  words don't include the words it shows (WCAG 2.5.3). `observe` gives each control `seen` (its
  visible text) and `named`; `find` / `sees` also match the visible text (a person taps what they see).
- **Rulebook words:** `ux.terms: [{ use, not: [words] }]` → `off-book` (warn) when a `not` word is on screen.
- **Screen reader:** with no dialog open, reading order counts from the `main` landmark.
- **History:** `bots/history/ux.json` (committed; moved from `bots/reports/ux-history.json`, copied
  over once) with flat numbers too: `ease`, `fails`, `warns`, `ease:<persona>`, `taps:<task>` (newbie).

`blocked` (fail): the primary action, or the control a task taps, has something else on top of
its centre (a tour bubble, a docked card, a toast). Large text = the root font size (rem layouts
grow, px text doesn't). Reading level counts prose only (paragraphs of 6+ words, 30+ words in all).
A screen whose heading or dialog title is a question is exempt from `no-primary`. A gradient-filled button counts as filled. A result (`ux.result`) may catch the eye. A game word inside an explained element counts as explained ("+D6"). Tappable words inside a sentence are exempt from the target size (WCAG 2.5.8). The screen-reader order check reads only the open dialog. The current tab/mode (`aria-current`, `aria-selected`) is never the primary. A control a task needs that is missing or covered within two taps of the persona's own disturbance (reload, back, rotate) is `lost-place` (warn), not `stall`. Before each tap the persona pauses `pauseMs` (default 350; impatient 120, chaos 100) — a bot otherwise taps faster than any person, and apps rightly ignore some instant taps (ghost-tap guards). The header / nav is not a cover (content scrolls under it).

Personas scale budgets (`tapsFactor`, `secondsFactor`) and strictness (reading grade, max choices,
thumb reach, target size, jargon). Rage taps count only taps that changed nothing. Headings are not
attention competitors. Fail findings exit 1, so a consumer may run the UX bots in its tests.

---

### 6.3 Functionality checks (since 1.4.0)

**Why:** a clean scripted run only proves the paths the flows take. The owner asked for checks any
game gets (2026-12-13): screens nobody scripted, data surviving versions and long play, worse
networks, and every bug turned into a test.

- **Explore** (`lib/explore.js`): each walk is a fresh context (half with the adapter's
  `initScript`, half a true first launch); it reads controls with `core/ux/observe.js` and taps by
  index (`__ux.tapAt`), weighting untried `(screen, label)` pairs 6:1, skipping the current tab and
  `explore.avoid` (+ sign/log out); fields get odd text (`explore.text`), selects a random option;
  native dialogs accepted or dismissed at random; popups closed; leaving the origin is noted and the
  walk goes home. Screen names are the UX signature with numbers folded (`Skills 3` = `Skills`).
  A "changed nothing" tap is measured without focus (title, URL, text length, element count, field
  values). Fail: `error`, `dead-end` (not a closable dialog; the walk restarts), `overflow`. Warn:
  `slow`, `unreached`. Note: `dead-tap` (twice), `off-site`, `deep` (fewest taps *seen*, > `maxTaps`).
  Failing walks (not `--quick`, not replays) → `regressions.json` `explore`.
- **Health** (`lib/health.js`) plays the adapter's session script through `runMode` on a one-device
  mode (`health.mode`, else the first non-network quick mode), seed 3000, quick opts, each part in
  its own `outDir/<part>`. *Saves*: a save is `{ version, at, mode, seed, storage }` (localStorage);
  loaded by an init script once per tab (`sessionStorage` flag); checked: no page error, controls
  on screen, `health.check`, nothing lost (`lost()`: key gone, or a value > 200 chars cut below
  half; `pb.` / `bots.` keys ignored) across a reload. *Update*: `opts.reloadAt` (default step 12)
  + after session 1; the `ux.update.sw` file is stamped through `override` (service workers are
  blocked in runs — the reload is what matters); data lost = `invariant`; stalls after are reported
  as "play couldn't carry on". *Soak*: per session CDP `JSHeapUsedSize` after GC, `Nodes`, storage
  bytes, ms, long tasks > 200 ms; warn when the last third vs the first third grows (memory > +15 MB
  and ×1.5; elements > +2000 and ×2; time > +3 s and ×1.8) or storage nears 5 MB. *Speed*: CDP
  throttle 150 ms / 200 KB/s down; budgets default 6 s, 6 MB, 150 requests (warn); offline: a context
  with service workers, wait for a controller, go offline, reload, settle — empty = fail.
- **Chaos** (runner, `opts.chaos`): see the run option. The stranger probe walks the hub's tree to
  depth 4 and asks `hub.rules` whether `pb-stranger-<hub>` may read, or write (a probe value or the
  same data, `.validate` included); reports the highest open place per kind, ids shortened.
- **Re-run / regressions / trail** (`lib/run.js`, runner): a failing result is played again with the
  same seed and `opts.trace` (a screenshot after every action, the last `traceLength` (8) kept per
  run, plus the finding's own picture) into `outDir/replay`; pass → `flaky: true, pass: true`;
  fail → the replay result replaces it (`confirmed`). Not on `--quick` or `--seed` runs, a real
  failure → `regressions.json` `run` (`{ id, key: mode@seed, mode, seed, opts: { sessions, chaos? }, found, added, lastSeen? }`).

### 6.4 Rules checks (since 1.5.0) — `adapter.rulebook`

**Why:** the referee checks only what flows happen to do, with whatever dice come up. The owner
asked for checks any game gets (2026-12-13): dice fairness, the book's own examples, edge values,
random characters, and proof that changed numbers are noticed. Decisions: screen only plus one dice
hook; chapter citations now, pages later.

- Each check runs on a **fresh page** in `rulebook.mode` (default: the first non-network quick mode,
  seed 5000; `initScript` applied), after `rulebook.setup(u)`. `u` = `{ page, screen, tap, type,
  choose, check, read, all, has, waitFor, closeDialogs, eval, wait, dice(list), go(route) }`; `tap`
  and friends throw when a control is missing (the check is reported as not run). `u.dice(list)`
  evaluates `rulebook.setDice` with `[[sides, value], …]`.
- **dice:** `{ id, rule, prepare?, roll(u) → reading, from?, value?(reading), rolls?, expect }`.
  `expect.faces` / `expect.dist` → χ² goodness of fit, limit by Wilson–Hilferty at p = 0.001, plus
  "a face expected 8+ times never came up" (both fail). `expect.p(reading)` + `expect.hit(reading)` →
  binomial z, |z| > 3.29 fails. Default 600 rolls (`--rolls`). `from: id` reuses that check's readings.
- **cases:** `{ id, rule, kind: "example" | "edge", cite, dice?, setup?(u), run(u) → reading,
  expect(reading) → [problems] }`. A thrown error = "couldn't play" (fail).
- **random:** `{ id, rule, rules?, count?, make(u) → reading, check(reading) → [problems] }`; a new
  page every 25; each distinct problem (numbers folded) reported once with a picture.
- **data:** `{ file, pattern, count? }` — regex over the file as served from `appRoot`, group 1 a
  number; only lines unique in the file; the number becomes n + 1 (n + 2 if n ≤ 1); `--mutants` (12)
  picked by seed. Played as a mutant (the existing route rewrite): cases first, then random checks
  (at most 20 states), then with `--deep` the quick bot set (`playMutant`). Missed = warn, not fail.
- Every check adds to `coverage` under its rule id(s); the summary's `noPage` lists non-manual rules
  whose `cite` lacks `p.`/`page` + a number.

### 6.5 UI checks (since 1.6.0) — `adapter.ui`

**Why:** the bots played and judged, but nobody looked at the screens. The owner chose (2026-12-13)
approved pictures with an approve command; the rest is judged from what is drawn, game-neutral.

- `ui: { screens: [{ name, open(u), mask?, storage?: false, init?, wait? }], setup?(u), mode?,
  themes?, sizes?, odd?, mask?, threshold? (0.001), tolerance? (40), fullPage?, format? ("png" |
  "jpeg"), quality? (85), maxFonts? (3), maxSizes? (10), lengthen? (0.4), approved?, accept? }`.
  `u` = the rules checks' verbs (`lib/verbs.js`). `setup` runs once; its localStorage is loaded
  before every screen (`storage: false` skips it; `init` = a page script before the adapter's own).
- Every screen opens on a **fresh page** (seed 4242, clock frozen at 2026-01-01 12:00 moving on with
  real time, reduced motion, service workers blocked), once per theme (`colorScheme`); the page is
  then resized to each size. Pictures: animations off, caret hidden, `mask` painted magenta.
- **Compare** in the browser (canvas): a pixel differs when a colour channel differs by more than
  `tolerance`; the picture differs when more than `threshold` of its pixels do, or its size changed.
  A difference picture (red) goes in the report. JPEG: same pixels give the same file, so comparing
  still works (Dragonbane: 28 MB of PNG → 5 MB).
- **`--approve`** copies the current pictures into `approved/` (all, or those whose screen name
  contains `--approve <text>`); a full approve also removes pictures of screens no longer listed
  (`picture-stale`, otherwise a note).
- **Layout** (first theme only): at every size and odd screen — `overflow` (fail), `offscreen`,
  `poke` (sticks out of the nearest ancestor that draws a box and doesn't clip), `cut` (clipped
  with no `…` or line clamp), `overlap` (two controls in the same layer — fixed / sticky / page —
  partly on top of each other; a small control placed inside a big one is by design), `bars`
  (fixed / stuck bars over 50% of the height, no dialog open). Each problem picture outlines the
  problems in red, the first scrolled into view.
- **Longer text:** problems after `lengthen` that weren't there before (by element, not label), plus
  `short` notes (a label now ending in `…`). Overflow here is a warn.
- **Consistency** (first theme, first size, every screen): `fonts`, `sizes` (warn); `look-varies`
  (same label, different fill / text colour / size / radius / height bucket, current tabs left
  out), `close-varies`, `near-colours` (notes); `main-varies` (warn).
- Exit 1 on: a new or changed picture, a screen that won't open, a page error, sideways scroll at a
  normal or odd size. `accept: [{ kind, screen?, why }]`. Report `bots/reports/ui/`.

### 6.6 Human understanding (since 1.8.0) — `adapter.understand`

**Why:** §3. Every other check knows what the app is for; a person doesn't.

- **Scan** opens each screen in a fresh phone context (stored data from `setup` / `ui.setup`; `storage: false` = first launch at the
  `new` help level), saves the picture and **only the words in front of the player** (top window, not covered, not scrolled away),
  and runs `__und.check`. Levels: `unclear` (someone would have to ask) and `rough`. A finding never fails the run without
  `--strict`; a screen that won't open or a page error does. The same fault in the same words on more than 3 screens is said once.
  `accept: [{ kind, screen?, why }]` = what the owner accepts. Reports `bots/reports/understand/`; history `understand`.
- **`--was`** opens the screens with `was: <revision>` on the app unpacked from git (`git archive`, so `appRoot` must be committed,
  not a build output). It proves the checks: a screen that confused someone should be found again, by these checks or the readers.
- **Pack** numbers the screens and writes no names, truth, versions or quotes into the folder (outside the project, so a reader has
  no reason to look around in it). The key stays in `bots/reports/understand/keys/`. **A reader that knows the app, the truth or what
  changed is worthless**: always a fresh `comprehension-beginner`.
- **Mark** is mechanical (unsure < 70, `help`, no proof, or proof that isn't among the words = guessed; 3+ unclear = rough); a
  confident wrong answer needs a judge: `judged.json` in the folder (`comprehension-marker`). A newer reading of a screen replaces
  the older one in the list.
- **Play** is a first launch in a daemon (30 lines of protocol: see · answer · tap · after …). `proof` is checked against the words on
  the screen: this is what stops an AI that knows role-playing games from “knowing” things the screen never said.
- Fixed checks that need CSS (`idea`, `remind`, `result`) stay silent until the adapter gives it.

---

## 7. The driver (`play-bots drive`) and its hooks

**Built-in steps:**

| Step | Effect |
|---|---|
| `new <mode> [seed]` | Runs `adapter.setup` on one device and saves the device storage. |
| `state` | Prints what a player can see. |
| `do "<label>"` | Presses a visible control by label: exact match first, then prefix, then contains; the top dialog first. |
| `choose "<option>"` | Picks an option in a picker. |
| `type "<text>"` | Fills the first empty text field. |

Steps chain in one call. State lives in `bots/.drive/state.json`: device storage, mode, seed and
route. Each call reloads the page, restores the storage, uses dice seed `seed×1000+n`, and calls
`goRoute(lastRoute)`. Networked modes are refused.

**Adapter hooks (`adapter.drive`), all optional:**

| Hook | What it is |
|---|---|
| `selectors` | `{ dialog, dialogBody, dialogTitle, screen, toast }`, CSS. |
| `route` | Page-side function source; returns the screen name. |
| `goRoute` | Page-side function source; takes `(r)`. |
| `stateLines` | Page-side function source; returns an array of lines. |
| `verbs` | `{ name: { arg: bool, help, run: async ({ page, arg, say, press }) => string } }` |

---

## 8. fakefire — the stand-in Firebase (semantics that must stay true)

**Data model (`tree.js`), shared by server and client:**
- Values are validated like the SDK, with synchronous throws: `undefined`, functions, NaN or
  Infinity, and keys containing `. # $ / [ ]` or control characters.
- Empty objects and arrays are not stored, and setting null prunes empty parents.
- Arrays are stored as objects keyed `"0","1",…`.
- `val()` returns an array when every key is a non-negative integer and `max < 2 × count`.
- Child order is integer keys numerically first, then strings.
- Queries: `orderByChild` + `equalTo`, `orderByKey`, `limitToLast`, `limitToFirst`.
- `{".sv":"timestamp"}` becomes the server time.
- A hub may hold up a message now and then (`spikes: { p, ms }`, `run --chaos`); a device's order is kept.

**Rules (`rules.js`):**
- `.read` and `.write` cascade: the first rule that grants, from the root down to the path, wins.
  No rule means denied.
- `$wildcards` bind the path segment.
- `auth`, `data`, `newData`, `root` and `now` are in scope, and for reads `query` (Firebase's names: `orderByChild`, `orderByKey`, `orderByValue`, `equalTo`, `limitToFirst`, `limitToLast`; a plain read has them unset), so query-based read rules work. An evaluation error means false.
- `.validate` runs on the written subtree and its ancestors.
- An `update` is checked path by path.

**Wire protocol (`hub.js`), same origin as the app, under `/__fakefire/<hub id>/`:**
- `GET stream?cid&uid` (SSE): first a `snapshot` event (`{tree, acked}`, serialised when sent),
  then `op` events (`{from, seq, puts:[{path, value}]}`).
- `POST write {cid, uid, seq, op, path, value}` returns `[{seq, ok, error?, path?}]`.
- `POST read {cid, uid, path}` returns `{ok}`.
- **Ordering:** the hub applies one device's writes in that device's `seq` order (out-of-order
  POSTs are held). Each device gets messages **strictly in the order the hub sent them**, through a
  FIFO per device drained by one timer. Each message is delayed (`latency/2` each way, seeded
  jitter). Never schedule deliveries with independent timers: Node doesn't order same-millisecond
  timers across durations, and that once delivered updates out of order.

**Client (`client.js`):**
- A local write applies at once and fires this device's listeners **synchronously**, as the SDK
  does. Its `ServerValue.TIMESTAMP` and push ids use this device's clock **corrected by the server's
  offset** (the snapshot carries the hub's `now`), as the SDK's `.info/serverTimeOffset` does — so a
  phone with a wrong clock (`--chaos clocks`) still stamps server time (since 1.4.1). It then goes to the server.
- The visible tree is the server tree plus this device's pending writes. A pending write is
  dropped on its echoed `op`, or by the snapshot's `acked` after a reconnect.
- A refused write rolls back, rejects with `code: "PERMISSION_DENIED"`, and logs a `FIREBASE WARNING`.
- A listener on an unreadable path never fires (it calls `cancel`).
- `once` / `get` resolve after the snapshot, with **the server's value** for that place (the read
  reply carries it) plus this device's own pending writes — never the device's copy, which may
  still be catching up (since 1.4.0). A listener's first answer still comes from the device's copy.
- Anonymous auth only. The uid persists in `localStorage["fakefire.uid"]`. Signing in again fires
  no auth event.
- Offline (`setOnline(false)`): writes queue and apply locally. Back online: a new stream, then the
  snapshot, then the queued writes in order.
- A write's promise resolves only when the server has applied it: each write response settles every write it applied (a held, out-of-order write waits for the response that released it), and a reconnect's `acked` settles the rest.
- A read (a listener's first answer, `once`, `get`) goes up only after the writes this device sent *before* it have settled (taken at the call), as one real connection orders them. Offline, the cache answers at once.
- `onDisconnect` is a no-op. `transaction` is best-effort. Only `on("value")` is supported; other
  event types log `fakefire:` and count as a page error.
- `window.__fakefire` exposes `{ pending, unsent, online, ready, setOnline, idle, trace? }`.
  Tracing is on with `FAKEFIRE_TRACE=1`.

**Modular SDK (`modular.js`):**
- A request for `…/firebasejs/<v>/firebase-app.js`, `-auth.js` or `-database.js` is answered with an ES module. Every module carries the guarded stand-in (whichever file loads first runs it once per page), then exports the modular functions over it, so data quirks, rules, delay and offline match the compat stand-in.
- Database: `getDatabase`, `ref`, `child`, `set`, `update`, `remove`, `push`, `get`, `onValue` (returns an unsubscribe; `onlyOnce`), `off`, `query` with `orderByChild` / `orderByKey` / `orderByValue` / `equalTo` / `limitToFirst` / `limitToLast` / `startAt` / `endAt`, `serverTimestamp`, `onDisconnect`, `runTransaction`, `goOffline` / `goOnline`. `onChild*` warn and do nothing.
- Auth: `getAuth`, `signInAnonymously`, `onAuthStateChanged`, `signOut`; Google popup/redirect reject. Other files (Storage, Firestore, …) throw when used.

**Node side:**
- `hub.denials` is surfaced as `sync` findings.
- `strangerProbe(hub, { depth, skip })` → `[{ kind, path, example }]` a stranger may read / write.
- `hub.byPath` and `hub.stats` go to the report.
- `FAKEFIRE_LOG=file` writes every write as a JSON line.

**Not covered:** Google's servers, the real network, Google sign-in, Storage, Firestore. Projects
must still play a session on real phones before relying on sync at a table.

---

## 9. init (`play-bots init`) — what it changes in a project

The command is `npx --yes github:arti47/play-bots init`. Options: `--game <name>`, `--update`,
`--main`, `--no-install`, `--root <dir>`.

**`package.json`** (created if missing):
- `devDependencies.play-bots = "github:arti47/play-bots#v<this version>"`. With `--update`, the
  pin moves to the version of the package that is running. With `--main` (or when the pin already
  ends in `#main`): `github:arti47/play-bots#main`, plus the script `bots:update` =
  `npm install --save-dev github:arti47/play-bots#main` (the lock records one commit of main; this
  takes the newest), and `pretest` / `prebots` / `prebots:quick` = `(play-bots latest || npm install --no-save
  github:arti47/play-bots#main || echo …)` — the fallback covers an installed copy too old to know
  `latest` (a pull without `npm install`), and offline it carries on (an existing
  pre-script becomes `play-bots latest && <it>`; never added twice), so every test and bot run uses
  the newest main. `--update` on a main project keeps `#main` and installs the newest main.
- `playwright-core` is added unless the project already has a Playwright package.
- Scripts: `bots` = `play-bots run` (it also replaces an old `node bots/run.js` script),
  `bots:quick` = `play-bots run --quick`, `bots:ux` = `play-bots ux`, `bots:ux:all` =
  `play-bots ux --personas all`, `bots:explore` = `play-bots explore`, `bots:health` = `play-bots health`, `bots:rules` = `play-bots rules`
  (and `prebots:ux` / `prebots:explore` / `prebots:health` = the latest step on `--main`).

**Starter adapter:** `bots/adapters/<game>/` from the templates, **only if `index.js` is
missing**. Your adapter is never overwritten.

**`.gitignore`:** adds `bots/reports/`, `bots/.drive/` and `bots/.ux-drive/` if missing.

**`.claude/agents/solo-rpg-playtester.md`, `.claude/agents/ux-stranger.md` and `.claude/skills/play-bots/SKILL.md`:** written if
missing, or always with `--update`. If git ignores them, init says so (use `git add -f`).

**The game tester (1.9.0):** `.claude/skills/game-tester/SKILL.md` and `.claude/agents/game-tester-checker.md`
written if missing or with `--update`; `.claude/game-tester/{LESSONS,STATE,RUNLOG,CASES}.md` and the two
`docs/` files written **only if missing** (never with `--update` — they hold the project's own lessons and logs).

**Install:** runs `npm install` unless `--no-install`.

`npx github:arti47/play-bots` runs **`main`**. So `main` must always be releasable, and
`package.json`'s version on `main` is the tag that init pins.

---

## 10. Versioning, releases and preventing divergence

**One source of truth:** the engine lives **only here**.

**Projects never copy `core/` or `lib/`.** They hold only their adapter and pin a tag. If a
project needs engine behaviour:
1. Generalise it here as a hook or option (with a default that keeps every other project working).
2. Release it.
3. Move the project's pin.

Never patch `node_modules/play-bots` in place. Never fork the core into a project.

**Semver on the adapter contract (§6–§9):**
- **patch:** bug fixes, no contract change.
- **minor:** new optional hooks, options or finding details. Existing adapters run unchanged.
- **major:** anything that makes an existing adapter, its seeds or its tags behave differently. A
  major change needs the owner's approval and a migration note in `CHANGELOG.md`.

**Projects that follow `main` (§12 Pin = `main`)** get every push to `main` on their next
`npm run bots:update` — and, set up by `init --main`, at once: `play-bots latest` takes the newest
main before every test and bot run. So **`main` must always be releasable**: before pushing
to `main`, run `npm test` here **and** play each main-following consumer's quick set on the new
code (step 2 below). Work in progress goes on a branch, not `main`.

**Release checklist (every release):**
1. `npm test` is green here.
2. Play every consumer's quick set (§12) on the new code:
   `npm i --no-save <path to play-bots>.tgz` (from `npm pack`), then `npm run bots:quick` in each
   consumer. Use a packed tarball, not `npm link`; a symlinked package can't find
   `playwright-core`.
3. Bump the version in `package.json` **and** `.claude-plugin/plugin.json` (keep them equal).
4. Update `CHANGELOG.md` and this file.
5. `claude plugin validate .` passes.
6. Commit to `main`, tag `vX.Y.Z`, then push `main` and the tag.
   **In Claude cloud sessions the git proxy refuses tag pushes (HTTP 403)**, though branch pushes
   work. There, push `main`, then ask the owner to create the tag on GitHub: Releases → Draft a
   new release → tag `vX.Y.Z` on `main` → Publish. Confirm with `git ls-remote --tags origin`
   before moving any pin. From a local machine, push the tag normally.
7. In each consumer pinned to a tag: `npx --yes github:arti47/play-bots init --update`, then
   `npm install`, then its tests. Commit the moved pin and the lock file. Consumers on `main`:
   `npm run bots:update`, its tests, commit the lock file.

---

## 11. Self-test (`npm test` → `test/run.js`)

`npm install` first; it needs a Chromium (§4 `env.js`). There are 148 checks:
- **Data model:** empty objects dropped, arrays, sparse keys, SDK validation throws, null prunes.
- **Rules:** own entry yes, others' no, GM-only node, no auth means no read.
- **Write order:** an early write is held, then applied in order; a held write's promise waits; a read waits for earlier writes.
- **Modular SDK:** files told apart, the database exports, one guarded stand-in per module.
- **Screen:** a `data-bot-value` reading wins on a button; a field's live `.value` wins on a field.
- **The demo game:** coin-quest plays clean in `solo`, `p2-tabs` and `p2-tabs-modular`.
- **Planted bugs caught:** a wrong referee becomes a `rules` finding; a write the rules refuse
  becomes a `sync` finding (compat and modular).
- **Rules coverage:** inventory validation, the exercised / not exercised / manual / gap sort with
  unknown ids, the no-inventory message, the demo's counts, the report matrix, `--strict-coverage`.
- **Mutants:** a planted bug is caught by its rule's check, an unnoticeable change is missed, a
  vanished `find` is stale, and the file on disk is unchanged.
- **UX bots:** a result dialog with only ✕ is a dead end + dialog-no-forward; with a Continue
  button it passes; a main action under a bubble is blocked; jargon; choice overload; a question's
  answers aren't "no primary"; closed `<details>` contents are off screen; `color-mix()` colours; ease; persona sets; the demo's tasks pass for a newbie
  and at 200% text and the report is written; the update check sees an app's prompt after a server-served
  new service worker, and still reports an app that never prompts.
- **Functionality (`test/functional.js`):** explore finds a page error, a dead-end dialog, a dead
  tap, maps screens with the fewest taps, reports an unreached screen, saves and replays a failing
  walk; health keeps a save, passes a clean app (save, update, 6 sessions, speed) and fails one
  that wipes an old save; the stranger probe reports only open places (and skips public ones);
  `once()` answers from the server while the phone lags; a phone an hour fast stamps server time; the server compresses text; the demo plays clean under every chaos
  part; a failing mode is replayed (real → trail pictures in the report, saved regression replayed
  by a quick run; first-try-only → flaky, passes); `--forget`.
- **Rules (`test/rulescheck.js`):** χ² fits a fair d20 and rejects one that never shows 20; z-test
  on a success rate; the demo's rulebook block passes and its planted number change is caught;
  coverage counts and `noPage`; a d20 that never shows 20 fails the dice check; a roll equal to the
  skill that fails is caught by the edge case.
- **UI (`test/uicheck.js`):** new screens fail until approved; a screen that won't open; a panel
  too wide for a small phone (only there); a label cut only with longer text; the same button
  looking different on two screens; two nearly identical greys; `--approve` takes all, the same app
  then passes; a changed colour fails only on its screen with a difference picture; `--approve
  <screen>`; a picture of a screen no longer listed.
- **UX stage 4 (`test/uxmore.js`):** the newbie does a task three times; a phone call that wipes
  saved data is lost work, turning the phone / going offline keep it; a control Tab never reaches
  fails for the keyboard player while real buttons are reached; a name without the shown words is a
  voice finding; an off-book word; history with flat numbers; trends: first line, worse (fails,
  ease, 10%+ slower), small changes and neutral counts not worse, the page and `--strict`.
- **Understanding (`test/understand.js`):** a confusing app (bare buttons, rulebook talk, a blank box, “they”, a range as a headline, a tab
  that isn't there) is caught and the same app made clear passes `--strict`; `--was` finds it in git history; a pack gives nothing
  away; marks; the list; the phone (no tap before the answers, false proof, `nextday`); a game with no `understand` block.
- **init:** the pin, the scripts (incl. `bots:ux`), the starter adapter, both agents, the skill and `.gitignore`; the game tester
  (skill, checker, memory, shared docs); `--update` leaves the adapter, the tester's memory and the project's lessons file alone; the starter adapter plays an app straight away.
- **Driver:** `new`, `do` plus an adapter verb, state carried between calls.

A new behaviour gets a check here. A contract change also gets a check in coin-quest.

---

## 12. Consumers (projects that pin play-bots)

| Project | Adapter | Pin | Notes |
|---|---|---|---|
| `arti47/dragonbane-player` | `bots/adapters/dragonbane/` (`index.js`, `flows.js`, `referee.js`, `tabs.js`, `drive.js`, `ux.js` — the first UX adapter: 7 tasks, `firstLaunch`; `rulebook.js` — the first rules table (28 rules) + `rulebook` block: dice hook on `Dice.d`, 4 dice checks, 8 cases, 60 Quick heroes, 9 data mutants; `ui.js` — the first UI block: 18 screens × light/dark × phone/desktop = 72 approved JPEG pictures; `ux.terms` + repeatable tasks (`u.attempt`) since 1.7.0) | `main`, **automatic** (since 2026-11-28; was `v1.0.0`): `play-bots latest` (its `pretest` / `prebots` / `prebots:quick`) installs the newest `main` before every `npm test` / bot run, so **a push to `main` here reaches it at once** | 13 modes (`solo`; `p2–p4-gm`, `p2–p4-co`; the same six with `-tabs`). Quick set = 7 one-device modes + `p3-gm-tabs`, run inside its `npm test`. Its tests also require `play-bots/core/fakefire/*` (fakefire spec) and `play-bots/lib/run` (bots spec), and its `tests/serve.js` routes the hub. |
| `arti47/dune-player` (Imperium Player) | `bots/adapters/imperium/` (`index.js`, `flows.js`, `referee.js`; `bots/package.json` = CommonJS, the app is ESM) | `v1.2.0` tag (no `ux` block yet — §0b once `v1.3.1` is tagged) | 7 modes (`solo`; `p2-gm`, `p3-gm`, `p2-co`, `p3-co`; `p2-gm-tabs`, `p3-co-tabs`). Quick set = all 7. Uses the **modular** SDK (Firebase v10). Rules inventory 71 rules + 23 mutants (all caught); its coverage line is the reference example. The app has a real *This device only* setting the one-device modes switch on. |
| `arti47/bladerunner-player` (Blade Runner Player) | `bots/adapters/blade-runner/` (`index.js`, `flows.js`, `referee.js`, `tour*.js`, `ux.js` — 7 tasks, `firstLaunch`, `level` → Rookie/Veteran; `bots/package.json` = CommonJS, the app is ESM) | `v1.3.2` tag | 4 modes (`solo`, `p2-table`; tours `tour-human`, `tour-replicant` outside the quick set). Quick set = `solo` + `p2-table`. Uses the **modular** SDK but plays local-only (`blockRoutes` keeps the live Firebase project out). Its update check passes on 1.3.2 (it found the 1.3.1 bug). |

Add a row when a project starts using play-bots. Before a major release, check every row.

---

| `arti47/litm-tracker` (Legend in the Mist Hero Tracker) | `bots/adapters/litm/` (`index.js`, `flows*.js`, `referee.js`, `rulebook.js`, `rules.js`, `ui.js`, `ux.js`) | `v1.7.0` tag | Where the understanding checks were first built (`bots/comprehend/`, 60 screens, 15 of them with `was` / `said`); to move to an `understand` block once `v1.8.0` is tagged. |

## 13. Known limits / roadmap

- **Understanding:** the beginners are AI. In the first proof one real confusion out of 15 (a missing next step) was found only by the
  fixed checks, and real people trip over things neither sees. Readers get still pictures; only `play` tests what a tap leads to.

- **Backends:** a stand-in exists only for the Firebase Realtime Database (v8/compat and v9+ modular SDKs; modular `onChild*` listeners are not supported). For
  Firestore, Supabase or a custom server, build a stand-in with the same shape: a hub routed by
  `env.serve`, plus a client served in place of the SDK.
- **Driver:** plays one device only (no networked modes).
- **The 24 upgrades** (§3, 2026-12-13) are all built: stage 1 = 1.4.0, 2 = 1.5.0, 3 = 1.6.0, 4 = 1.7.0.
- **Voice control** is judged from names only (no speech engine); **keyboard** from Tab / Shift+Tab / arrows / Enter.
- **UI pictures** depend on the machine's fonts and renderer: approve and compare on the same kind
  of machine (the cloud sessions' Chromium on Linux for Dragonbane).
- **Explore** sees only what `observe.js` counts as a control (no canvas games, no gestures).
- **Health / soak** measures memory with Chromium's CDP only.
- **Timing:** phone-each runs replay each bot's *choices* from the seed. Timing between tabs can
  change the exact story.
- **Licence:** none, by choice (§3).
- **History, for context:** the phone-each mode found real sync bugs in the first consumer:
  - Firebase dropping empty lists crashed other phones;
  - fight changes from other phones never refreshed the screen;
  - two phones echoed HP back and forth in thousands of writes a minute.

  Those are the bug classes this engine exists to catch. Keep its checks sensitive to them (the
  write-storm finding, cross-device comparisons after `settle`).
