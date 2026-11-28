---
name: port
description: Port play-bots to the game in the current project — tag the app's controls, write the adapter's modes, flows, session script and rules referee, and get the bot run clean. Use when the user asks to port, extend or adapt the play bots to their game, add a play mode, or add a phone-each (synced) mode.
---

# Port play-bots to this game

Read `node_modules/play-bots/README.md` ("Porting to another game") first, and look at the example
adapter it points to. Then work in this order, asking the user one question at a time when a
decision is theirs (which modes, how many players, GM or GM-less, which rules to referee):

1. **Learn the game from the app**: its rules data, tutorial and spec. Write down how a roll is
   resolved, the session loop, and how a session ends. Never fill gaps from memory of the game.
2. **Tag the app**: add invisible `data-bot="…"` attributes to every control a player uses and
   every number the referee needs (readings as `data-bot-*`). Name tags by meaning, not looks.
   Tags must not change what players see or how the app behaves.
3. **Modes and seats** in `bots/adapters/<game>/index.js` (`modes`, `seats`, `modeLabel`,
   `initScript`, `screenMap`, `styleHints`).
4. **Flows** in `flows.js`: one function per thing a player does, using only `ctx.screen` taps and
   reads (`tap`, `type`, `choose`, `read`, `all`, `waitFor`) and `ctx.need` for required controls.
5. **Referee** in `referee.js`, written from the rulebook, never from the app's code.
6. **Session script** (`setup`, `playSession`, `finish`, `story`, `invariants`).
7. **Run** `npx play-bots run --quick --modes solo` until clean, then the group modes, then full
   runs (`npm run bots`). Every finding is either an app bug (fix it, with the user's agreement if
   it changes behaviour) or a bot mistake (fix the bot). Say which, every time.
8. **A phone each** (optional, Firebase Realtime Database apps): add `network(mode)` and a
   `device` per seat; act through `ctx.on(bot)` and call `ctx.settle()` before comparing devices.
9. **The AI player** (optional): `drive` hooks in the adapter so `npx play-bots drive` can print
   the game state; then the `solo-rpg-playtester` agent can play a session.

Report progress the way the project's instructions ask (e.g. its CLAUDE.md).
