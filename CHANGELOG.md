# Changelog

## Unreleased (on `main`)
- `init --main`: follow `main` instead of a release tag; adds the script `bots:update`. A project
  already on `main` stays on it with `init --update`. Contract unchanged.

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
