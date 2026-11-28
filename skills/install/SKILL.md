---
name: install
description: Install play-bots (bots that play a tabletop-RPG web app through its real screens) into the current project. Use when the user asks to install, add or set up the play bots, the game bots, or play-bots in a project.
---

# Install play-bots in this project

1. Find the project root (the folder with `package.json`; if there is none, the repository root).
   Check it is a web app the bots can open: an `index.html` (or a build folder that has one) and
   no login wall before play. If it needs a build step, note the output folder for `appRoot`.
2. Run, from the project root:
   `npx --yes github:arti47/play-bots init`
   (add `--game <name>` to name the adapter folder; `--no-install` to skip `npm install`).
   It pins `play-bots` to a release tag in `devDependencies`, adds `playwright-core`, the scripts
   `bots` and `bots:quick`, a starter adapter in `bots/adapters/<game>/`, `.gitignore` lines, the
   `solo-rpg-playtester` agent and a project skill in `.claude/skills/play-bots/`.
   If the user wants every change to play-bots to reach the project at once, add `--main`: the
   project follows play-bots' `main` and runs `play-bots latest` before every test and bot run.
3. Run `npx play-bots doctor`, then `npm run bots:quick`. The starter adapter "wanders" through the
   app, so this already reports JS errors, dead ends and sideways scrolling. Open
   `bots/reports/latest/index.html` and summarise the findings for the user.
4. Tell the user what was added (files, scripts) and offer the next step: porting the bots to their
   game (`/play-bots:port`), which tags the app and writes real flows and a rules referee.
5. If the project is a git repository, commit on a branch only if the user asked for commits.

If `npx github:…` cannot reach GitHub, say so and suggest adding the package by hand:
`"play-bots": "github:arti47/play-bots#v<version>"` in `devDependencies`, `npm install`, then
`npx play-bots init --no-install`.
