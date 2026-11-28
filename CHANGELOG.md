# Changelog

## Unreleased (on `main`)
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
