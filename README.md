# play-bots

Bots that play your tabletop-RPG web app through its real screens. They report where play
breaks, where a rule was applied wrong, and where two views of the same thing disagree.

- **Solo play, or a table of 2–4 players**, with a GM bot or without one.
- The table can **share one device** (pass-and-play), or **each seat can have its own phone** (a
  browser tab). In the phone-each modes the phones sync through a stand-in Firebase that enforces
  your app's own security rules.
- Seeded, replayable runs; four play styles (Fighter, Caster, Cautious, Chaos); an HTML report with
  screenshots and the story the bots wrote.
- An **AI player**: a Claude Code subagent that plays a session the way a person would and reports
  what confuses.

The engine is game-neutral. Each project adds a small **adapter** for its own game and screens. The
first project to use it is a Dragonbane app; `examples/coin-quest` is the smallest complete example.

## Install

**In a terminal**, from your project's folder:

```bash
npx --yes github:arti47/play-bots init
npm run bots:quick
```

`init` makes these changes:
- pins `play-bots` to a release tag in `devDependencies` and adds `playwright-core`;
- adds the scripts `bots` and `bots:quick`;
- writes a starter adapter in `bots/adapters/<game>/`;
- adds `bots/reports/` and `bots/.drive/` to `.gitignore`;
- installs the AI playtester agent (`.claude/agents/`) and a project skill
  (`.claude/skills/play-bots/`) that tells Claude how the bots work in that project;
- runs `npm install`.

The starter adapter already plays: a "wanderer" taps through the app, and the core reports JS
errors, dead ends and sideways scrolling. Options: `--game <name>` names the adapter folder,
`--no-install` skips `npm install`, `--main` follows play-bots' `main` branch instead of a release
tag (see below).

**In Claude Code**, add the plugin once (it works in every project afterwards):

```
/plugin marketplace add arti47/play-bots
/plugin install play-bots@play-bots
```

Then, in any project:
- `/play-bots:install` (or just say "install the play bots") runs the steps above and reads you the first report.
- `/play-bots:port` (or "port the play bots to this game") tags your app, writes the adapter's flows
  and rules referee, and plays until the run is clean.

**Update** a project to the latest release:

```bash
npx --yes github:arti47/play-bots init --update   # moves the pin, refreshes the agent and the skill; never touches your adapter
npm install && npm run bots:quick
```

**Follow `main` instead of a release** (every change reaches the project, without waiting for a tag):

```bash
npx --yes github:arti47/play-bots init --main     # pin #main; run `play-bots latest` before test / bots / bots:quick
```

From then on every `npm test`, `npm run bots` and `npm run bots:quick` first takes the newest
`main` into `node_modules` (`play-bots latest`; package.json and the lock file are not touched, no
network → it keeps the installed copy, `PLAY_BOTS_LATEST=0` skips it). `npm run bots:update` also
moves the lock file's commit, the fallback for a fresh `npm ci`. A project on `main` stays on
`main` with `init --update`. The trade-off: a bad change on `main`
reaches every project that follows it on its next update.

Needs Node 18+ and a Chromium the bots can find: Playwright's own browser, or set `CHROMIUM_BIN`.
`npx play-bots doctor` checks the browser, the adapter and the app folder.

## Run

```
npx play-bots run                         full campaigns, every mode, fresh seeds
npx play-bots run --quick                 one short session per mode (the adapter's quickModes), fixed seeds
npx play-bots run --modes solo,p3-gm      only these modes
npx play-bots run --seed 1234             replay one mode exactly (the report prints each mode's seed)
npx play-bots run --base 757277571        replay a whole run (the terminal prints the base)
npx play-bots run --sessions 5            a longer campaign
npx play-bots run --parallel 2            modes played at once
npx play-bots run --tabs                  only the phone-each modes
npx play-bots run --latency 200,600       slower network for the phone-each modes (ms, min,max)
npx play-bots run --no-offline            don't drop a phone off the network mid-scene
npx play-bots run --game <name>           pick an adapter when the project has several
```

The report is written to `bots/reports/latest/index.html`. For each mode it shows:
- the seats and their play styles;
- any findings, each with a screenshot;
- the story the bots wrote;
- every action they took.

The same data is in `results.json`. The command exits with code 1 if any mode fails, so it can
gate CI.

**What fails a run:**

| Type | Meaning |
|---|---|
| `error` | a JS error on the page |
| `stall` | the game needed something and the screen didn't offer it (missing or greyed-out control, a fight or wizard that stopped moving) |
| `rules` | the referee worked a result out from the rules and the app showed something else |
| `invariant` | something that must always hold didn't (HP above max, a roll that never reached the story, the page scrolling sideways) |
| `consistency` | two screens disagree about the same thing (on one phone, or between phones) |
| `sync` | the shared database refused a read or write under the app's own security rules, a phone never got something sent to it, or one action set off a storm of writes |

A `note` is worth a look but doesn't fail the run.

## Rules coverage and mutants

A bot run is only as good as its referee, and a referee only checks what its author wrote. So the
adapter lists **every rule the rulebook defines** in `rules` (the rules inventory: id, what the
book says, a citation, and a status — `checked`, `manual` with a reason, or `gap` with a reason),
and every referee check reports through `ctx.verify(bot, ruleId, findings)`.

The report then opens with a **Rules coverage** matrix: which rules were checked and how often,
which are checked but were **not exercised** (no bot did the thing, so the run proves nothing about
them), which are manual, and which are gaps. A pass reads "covers 41 of 63 rules", never just
"clean". `play-bots run --strict-coverage` fails a run whose checked rules didn't all run.

To prove the checks catch bugs, add **mutants** — `{ id, rule, file, find, replace, modes? }` — and
run `npx play-bots mutate`. Each one is planted in the file as it is served (your files are never
changed); the referee must catch it. A **missed** mutant is a weak check; a **stale** one no longer
matches the code.

## A phone each

For apps on the Firebase Realtime Database (v8 / compat or v9+ modular SDK), an adapter can give a mode a device
per seat. Each seat gets its own browser tab with its own storage, like separate phones. The
phones sync through **fakefire** (`core/fakefire/`), a stand-in for the Firebase Realtime Database
that the bot runner serves in place of the Firebase SDK. Nothing goes to Google, and nothing needs
setting up. It behaves like the real thing where apps trip up:

- a local write shows on this phone at once, then goes out; every phone gets changes in server order, after a network delay;
- your `database.rules.json` is enforced (including query-based read rules): a refused write rolls back and is reported;
- empty objects and lists are not stored, and dense arrays come back as arrays;
- bad values throw like the SDK (undefined, NaN, keys with `. # $ / [ ]`);
- offline: writes queue and apply locally, and go out in order on reconnect.

The session script waits for the network to go quiet (`ctx.settle()`), then compares the phones.
It does not test Google's servers, the real network, or Google sign-in: play a session on real
phones before relying on it at the table.

Debugging a phone-each run:
- `BOTS_DEBUG=1` lets your adapter add detail;
- `FAKEFIRE_LOG=file` writes every database write as a JSON line;
- `FAKEFIRE_TRACE=1` records what each phone received.

## Porting to another game

1. **Make the app playable on one device.** It needs several characters, a way to switch who is
   playing, and no login wall. If it syncs online, keep a local mode.
2. **Tag the app.** Put `data-bot` on every control a player uses and every number a referee
   needs. Readings go on the same element as `data-bot-*` attributes, e.g.
   `data-bot="hero-vitals" data-bot-hp="8" data-bot-hpmax="11"`. Name things by what they mean in
   the game (`roll-go`, `hero-vitals`), not by how they look. Players never see the tags, and a
   redesign doesn't break the bots as long as the tags stay.
3. **Write `bots/adapters/<game>/index.js`.** `init` gives you a starter. It exports:
   - `name`, `appRoot` (relative to the project root), `entry`, `viewport`, `blockRoutes`
   - `modes`, `quickModes`, `modeLabel(mode)`, `seats(mode)` → `[{ role: "player" | "gm", seat, device? }]`
   - `quick` / `full` → `{ sessions, scenes, beats, … }` (your session script reads these)
   - `initScript(mode)` → a script string that sets device storage before the app boots (settings, no tutorial)
   - `screenMap` → maps the core's names to your tags, e.g. `{ "dialog-close": "modal-close" }` or `{ css: "…" }`
   - `styleHints` → per style, your game's leanings (preferred classes, stat order)
   - `setup(ctx)`, `playSession(ctx, sessionIndex)`, `finish(ctx)`, `story(ctx)`
   - `invariants(ctx)` → `[{ type?, message, detail? }]`, checked after every action
   - `network(mode)` (optional) → `{ devices: ["GM's phone", …], rulesFile, sdk, latency }` for a phone each
   - `drive` (optional): hooks for the AI player's driver (`route`, `goRoute`, `stateLines`, `verbs`)
4. **Write the referee from the rulebook, not from the app's code.** Some patterns:
   - **d20 roll-under (Dragonbane):** success = roll ≤ target.
   - **Dice pools (Year Zero):** count the successes.
   - **2d6 bands (PbtA):** check which band the total falls in.
   - **D&D 5e:** compare d20 + modifier against AC or a DC.

   Damage, resources and clocks follow the same pattern: work the expected value out from the
   inputs shown on screen, then compare it with what the app shows afterwards.
5. **Run `npx play-bots run --quick --modes solo`** until it's clean, then the group modes, then full runs.
6. **A phone each (optional):** give each seat a `device` index and add `network(mode)`. In the
   session script, act through `ctx.on(bot)` (that bot's phone) and call `ctx.settle()` before
   comparing phones. A backend other than Firebase needs its own stand-in in the same shape: a hub
   the static server routes to, and a client script served in place of the SDK.

**What the core gives you:**
- seats and turn order, the four play styles, seeded dice and replays;
- stall detection for any control the game needs, page-error capture, and screenshots on failures;
- the report, and running modes in parallel;
- for Firebase apps: a phone per seat, rules enforcement, and refused-write and write-storm findings.

**The context your adapter plays through:**
- `ctx.act(bot, label, fn)` runs one action and checks it afterwards.
- `ctx.need(bot, name, opts, why)` taps a control the game needs; if it's missing, that's a stall.
- `ctx.find(type, message, detail, bot)` reports a finding.
- `ctx.screen.tap / type / choose / check / read / all / has / waitFor / closeDialogs`
- `ctx.rng` (the bots' own seeded randomness), `ctx.intent(bot, available)` (choice by play style)
- `ctx.on(bot)`, `ctx.settle()`, `ctx.devices`, `ctx.networked`

Phone-each runs replay each bot's choices from the seed, but timing between phones (and so the
exact story) can differ from run to run.

## UX bots — is the app easy to use?

The scripted bots check the rules; the UX bots check whether **a person** gets through. Personas
(a total newbie, an impatient tapper, a child, a rules veteran, 200% text, a screen-reader user,
colour-blind, a dim room, a bad network, one-handed, a small phone, a tablet…) play your tasks
through the real screen, tapping controls **by their visible label**. After every tap the screen is
checked:

| Fails the run | Warns |
|---|---|
| **dead end** (nothing to do but close) · **a result dialog whose only way on is ✕** · an action with no visible feedback · unnamed controls · sideways scrolling · a broken task budget · page errors · a control the task needed is missing · serious accessibility (axe) | no clear next step · too many equal choices · unexplained game words · reading level · small tap targets · main action out of thumb reach · something else catches the eye first · faint text · cut-off labels · dead taps · rage taps · going back and forth · slow responses · help needed · lost place after an interruption · a mistake that can't be undone · no "update available" prompt |

Also run (since 1.7.0): the **learning curve** (the newbie does each task three times on the same
device — it must never take more taps, help shouldn't be needed again), **interruptions part-way
through a task** (a reload, a week away, a phone call, turning the phone, losing the connection —
saved data must survive and the task carry on), a **keyboard-only** player (Tab / Shift+Tab /
arrows / Enter: every control reachable, focus visible) and a **voice-control** player (a control's
name must contain the words it shows), and the **rulebook's own words** (`ux.terms: [{ use: "kin",
not: ["race", "species"] }]`). And: **undo**
of a mistake, a **new app version** deployed mid-session, a reading-order check for screen
readers, **pixel baselines** (what changed since the accepted look), tap **heatmaps**, an **ease
score** 0–100 with a trend over runs, **A/B** variants, **replay** with video and **shrink** (the
shortest tap list that still shows a finding).

```
npm run bots:ux                       # quick personas: newbie, impatient, rules veteran, large text
npm run bots:ux:all                   # every persona
npx play-bots ux --personas child,gm --tasks first-roll
npx play-bots ux --variant a,b        # A/B (adapter ux.variants)
npx play-bots ux --update-baseline    # accept today's look
npx play-bots ux replay newbie-first-roll --video --shrink
npx play-bots ux compare <reportA> <reportB>
```

Report: `bots/reports/ux/index.html` (stuck points ranked by how many personas hit them, with
pictures). Exit 1 on any fail finding.

**Upgrade to get it.** A project following `main` already has it (`play-bots latest` runs before
every test and bot run; `npm run bots:update` moves the lock). A project pinned to a tag:
`npx --yes github:arti47/play-bots init --update && npm install` — this adds the `bots:ux` scripts
and the `ux-stranger` agent and never touches your adapter.

**Activate it** — add a `ux` block to your adapter:

```js
ux: {
  tasks: [   // what a person does, step by step, by visible label; a budget each
    { id: "first-roll", goal: "Make a first roll and carry on", budget: { taps: 6, seconds: 30 },
      async run(u) { await u.tap("Roll", { result: true }); await u.tap("Continue"); await u.expect("Your turn"); } },
  ],
  jargon: [{ word: "bane", plain: "a harder roll" }],   // words a newcomer won't know
  explained: ".gloss",          // CSS: words the screen explains (not counted as jargon)
  result: ".roll-result",       // CSS: where results appear (for "result with no way on")
  nav: "nav", help: ".help-btn", dialog: "[role=dialog]",
  firstLaunch: true,            // start each task as a first launch (skip the adapter's initScript)
  level: (lvl) => `localStorage.setItem("help-level", "${'${lvl}'}")`,   // persona level → the app's own help level
  undo: [{ id: "remove-item", what: "Remove an item by mistake", mistake: async (u) => { … }, undo: ["Undo"] }],
  update: { sw: "service-worker.js", prompt: ".update-toast" },
  quiz: [{ q: "How many HP does your hero have?", answer: "() => document.querySelector('.hp').textContent" }],
  strangerGoals: ["Make a hero and play one scene"],
  ends: ["Game over"], accept: [{ kind: "small-target", screen: "Settings" }],
},
```

`u` in a task: `tap(label | {tag} | {css} | n, {result, soft, mayDoNothing, help})`, `sees(label)`, `type(label | css, text)`,
`choose(css, option)`, `expect(textOrCss, why)`, `look()`, `wait(ms)`, `eval(fn)`, `note(text)`.

**The AI stranger.** `init` installs `.claude/agents/ux-stranger.md`. Ask Claude Code: *"Use the
ux-stranger agent as a total newbie: make a hero and play one scene."* It plays from the screen
only (screenshots, words, numbered controls) through `npx play-bots ux drive …`, predicts every tap,
says when it is surprised or stuck, takes a quiz on what the app taught it, explains the game back
and critiques the worst screens. Its sessions are merged into the next `npm run bots:ux` report.

**"I'm stuck" button for real testers.** `npx play-bots ux install-stuck` copies a dev-only
button that a tester turns on with `?stuck`; it saves what they tapped and saw. Then
`npx play-bots ux stuck <file.json>` checks that screen, or
`npx play-bots ux drive new --from <file.json>` lets the AI stranger carry on from there.

## Understanding — does a beginner know what to do?

The other checks prove the app works. This one asks what a person who has never played makes of it: what do I do next, which
button, what will happen, what do I type, what must I not do, where am I, is anything still waiting?

```bash
npm run bots:understand                     # fixed checks on every screen + a picture and the words of each
npx play-bots understand pack               # numbered screens for the AI beginners, with nothing given away
#   then, in Claude Code, two fresh comprehension-beginner agents: "You are the careful beginner. Read <folder>" / "… hurried …"
npx play-bots understand mark <folder>      # wrong, unsure (< 70%) or needing help = a problem; one list, worst first
npx play-bots understand play ann open      # a phone for a beginner who plays a whole game (the agent does this)
```

A game with a `ui` block needs nothing more. To get better answers, add an `understand` block to the adapter:

```js
understand: {
  hint: "It's a story game you can play alone.",          // all a beginner is told
  sel: { idea: ".suggestion", reason: "small", card: ".card", nav: "nav, header" },
  talk: [/as per the rulebook/],                           // wording that has no place in the main text
  dice: [[6, 4], [6, 3], [6, 6], [6, 5]],                  // so every kind of result turns up in `play` (needs rulebook.setDice)
  extra: "() => document.querySelector('.next-step') ? [] : [{ what: 'nothing says what to do next' }]",
  screens: [
    { name: "After a roll", open: async (u) => { … }, truth: "It worked, at a cost. Choose what goes wrong." },
    // a screen that confused a real person, on the version they saw: --was must find it again
    { name: "Danger card", open: …, truth: …, was: "a1b2c3d", said: "What do I do here?" },
  ],
}
```

How to use it well: prove it first with `--was` on screens that confused someone; read every **changed** screen with both
beginners before a release and the whole app on request; start a fresh agent each time and never tell it what changed. The
beginners are AI: they catch a lot, but a real person playing is still the best test.

## Rules checks — does it follow the book?

`npm run bots:rules` (since 1.5.0) checks the game against its rulebook, through the real screen.
Your adapter's `rulebook` block says what to check, written from the rulebook (never from the
app's code):

- **dice** — many rolls through the real Roll button, tested against the odds the rules give: a
  die's faces, keep-lowest (boon) / keep-highest (bane), a success chance. A face that never comes
  up, or a χ² past the p = 0.001 limit, fails. `from: id` reuses another check's rolls.
- **cases** — the rulebook's worked examples and the edge values (a roll equal to the skill, a 1,
  a 20, two boons, a boon and a bane together…), each with the dice set first through the
  adapter's one hook, `setDice` (a page function that sets the next dice).
- **random** — many random characters or states made through the screen (e.g. a Quick hero ×60),
  each checked against the rules that must always hold (HP = CON, movement, skill levels…).
- **data** — planted changes to the numbers in your data files (a kin's movement, a table value):
  each must be caught by a case or a random check (`--deep` also plays the quick bot set).

```
npx play-bots rules                       # everything (dice 600 rolls each, 60 random states, 12 planted changes)
npx play-bots rules --only cases,random   # the fast part
npx play-bots rules --rolls 1000 --count 100 --mutants 20 --deep
```

Every check counts toward **rules coverage** under its `rule` id (`adapter.rules`), and the rules
table lists rules whose `cite` names no page. Report: `bots/reports/rules/index.html`.

## Trends — better or worse over time?

Every check you run (`bots`, `bots:ux`, `bots:ui`, `bots:rules`, `bots:explore`, `bots:health`)
adds a line of numbers to `bots/history/<part>.json` — commit it — and says what got worse since
the last run. `npm run bots:trends` (or `npx play-bots trends`) draws them all on one page
(`bots/reports/trends/index.html`): a line per number, latest vs before vs best, worse ones red.
`--strict` exits 1 when anything got worse. The quick gate inside `npm test` doesn't add lines.

## UI checks — does every screen still look right?

`npm run bots:ui` (since 1.6.0). Your adapter's `ui` block lists the screens and how to open each
one through the screen:

```js
ui: {
  setup: async (u) => { /* make a hero once; its saved data is loaded before every screen */ },
  screens: [
    { name: "Heroes", open: (u) => u.tap("nav-home") },
    { name: "Skill roll · result", async open(u) { await u.tap("roll"); await u.dice([[20, 5]]); await u.tap("roll-go"); } },
  ],
  format: "jpeg",          // optional: much smaller pictures for textured apps
  accept: [{ kind: "main-varies", why: "the home screen's main action is a big tile by design" }],
}
```

- **pictures** — every screen in light and dark, on a phone and a desktop, compared with the approved
  picture in `bots/approved/ui/` (commit it). A new or changed look **fails until you approve it**:
  the report shows approved | now | the difference in red. Happy with it?
  `npx play-bots ui --approve` (all) or `npx play-bots ui --approve "Hero sheet"` (one screen).
- **odd screens** — a 320 px phone, a phone on its side, a tablet, the largest text: sideways
  scroll, something off the edge or sticking out of its panel, text cut off, controls on top of
  each other, fixed bars covering most of the screen. Each problem is outlined in red in a picture.
- **longer text** — every word 40% longer (as a translation would): what breaks that didn't before.
- **consistency** — fonts and text sizes in use, the same button looking different on different
  screens, close buttons of different sizes, the main button changing its look, nearly identical colours.

```
npx play-bots ui                          # everything
npx play-bots ui --only pictures --screens "Hero sheet,Story"
npx play-bots ui --approve
```

Pictures depend on the machine's fonts: approve and compare on the same kind of machine.
Report: `bots/reports/ui/index.html`.

## Functionality checks — does it keep working?

Four checks every game gets, game-neutral (since 1.4.0):

**Free exploration** (`npm run bots:explore`). A bot taps around at random — no task, untried
controls first, typing odd text into fields — and maps every screen it reaches. It fails on page
errors, dead ends (nothing to tap and no way to close) and sideways scrolling; it notes controls
that changed nothing, slow taps and links that leave the app; from the map it lists how many taps
each screen took and which screens it never reached (`ux.screens` / `explore.screens`).

```
npx play-bots explore                 # 8 walks × 80 taps, fresh seeds
npx play-bots explore --quick         # 3 × 30, fixed seeds
npx play-bots explore --seed 77 --walks 1 --taps 120    # replay one walk
```

**Health** (`npm run bots:health`), through your adapter's own session script:
- **old saves** — every saved game in `bots/saves/` (one per release) opens with no page error,
  shows a screen, keeps its data across a reload, and passes your `health.check`. Make one per
  release with `npx play-bots health save <version>` and commit it; `--app <dir>` makes one from
  an older checkout (`git worktree add <dir> <old commit>`);
- **a new version mid-game** — a reload in the middle of a session and between sessions: no saved
  data lost, and play carries on;
- **many sessions** (`--sessions 50`) — memory, page size, saved-data size and time per session
  must not keep growing; warns before the browser's storage fills;
- **speed and offline** — first load on a slow phone connection against budgets
  (`health.budgets: { loadMs, bytes, requests }`), and with a service worker, that the app opens
  offline after one visit.

**Harder sync** (`npx play-bots run --chaos`, phone-each modes): messages held up for seconds now
and then, phones whose clocks are off (+1½ min, −47 s, +1 h, −10 min), phones dropping off the
network between actions, and at the end a **stranger** — signed in, not in the game — tries to read
and write every place in the data under your security rules. List places that are meant to be
open in `network(mode).public: [regex]`. Parts: `--chaos spikes,clocks,offline,stranger`.

**Every bug becomes a test.** A failing mode is played again with the same seed, this time with a
picture of every step: passing the second time, it is **flaky** (a timing race — reported, not
failed); failing again, it is real, and its findings come with the steps that led to them. A real
failure from fresh seeds is saved to `bots/regressions.json` (commit it); a quick run replays the
newest five (`regressionsInQuick`), `run --regressions` replays them all, `run --forget <id>`
removes one. Failing exploration walks are saved too (`explore --regressions`).

Reports: `bots/reports/explore/`, `bots/reports/health/`. Kept over time and committed:
`bots/saves/`, `bots/regressions.json`, `bots/history/health.json`.

## The game tester — "quick test" / "full test"

`init` installs a tester for the whole app: the skill `.claude/skills/game-tester/SKILL.md`, a
read-only checker agent `.claude/agents/game-tester-checker.md`, the tester's memory
`.claude/game-tester/` (lessons, state, run log, cases — the project's own, never overwritten), and
two shared docs in `docs/` if missing: `PLAY-TOGETHER-AND-LESSONS.md` (a coached-game prompt at the top, and the
problems people found in earlier apps at the bottom, each with a check question — one file you hand
from app to app) and `game-app-testing-guide.md` (84 checks).

In Claude Code say **"quick test"** (~45 min: tests, quick bots, rules, UX and UI checks, one AI
play session, the lessons check) or **"full test"** (hours: + explore, health, chaos, all personas,
understanding, three play sessions). It writes `docs/TEST-REPORT-<date>.md` — every finding with
steps, evidence and *observed / simulated / predicted* — and never changes app code; the checker
rejects a report with unsupported claims. Before each run it merges new patterns from this
package's copy of that file, so a lesson learned in one app reaches the next.

## The AI player

The scripted bots catch breakage. Confusion needs a reader. That reader is the
`solo-rpg-playtester` subagent, which `init` installs in `.claude/agents/`. Ask Claude Code to
"playtest a 3-player GM game" and it plays through the driver:

```
npx play-bots drive new solo 7          seat a table (the adapter's setup makes the characters)
npx play-bots drive state               what a player can see
npx play-bots drive do "Roll"           press the visible control with this label (dialogs first)
npx play-bots drive choose "Fox"        pick an option
npx play-bots drive type "The Old Mill" fill a text field
npx play-bots drive journal             an adapter's own step (drive.verbs)
```

It presses controls by their visible label, makes decisions from what the screen says, writes
the story, and reports anything a person would trip over.

## Use from code

```js
const { runAll, serve, Screen, fakefire, report } = require("play-bots");
```

## Develop

```bash
npm install && npm test     # the data model and rules, the demo game in both modes, planted bugs caught, the UX checks, init, the driver
```

Working on play-bots itself (any Claude account): read [`CLAUDE.md`](CLAUDE.md) first — the
decisions, the adapter contract, the release checklist and the rules that keep projects in step.
