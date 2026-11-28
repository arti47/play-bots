/* lib/project.js — where things live in the project that installed play-bots.
     <root>/                      the nearest folder with a package.json (or --root)
       bots/adapters/<game>/      your adapter (index.js exports the adapter)
       bots/reports/latest/       run reports (gitignored)
       bots/.drive/               the AI player's driver state (gitignored)
   Paths an adapter gives (appRoot, network().rulesFile) are relative to <root>. */
const fs = require("fs");
const path = require("path");

function findRoot(start = process.cwd()) {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, "package.json"))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return path.resolve(start);
    dir = up;
  }
}

const botsDir = (root) => path.join(root, "bots");
const adaptersDir = (root) => path.join(botsDir(root), "adapters");

function listGames(root) {
  try { return fs.readdirSync(adaptersDir(root)).filter((d) => fs.existsSync(path.join(adaptersDir(root), d, "index.js"))); }
  catch (_) { return []; }
}

// The adapter for --game, or the only one there is.
function loadAdapter(root, game) {
  const games = listGames(root);
  if (!games.length) throw new Error(`No adapter found in ${path.relative(process.cwd(), adaptersDir(root)) || adaptersDir(root)}. Run "npx play-bots init" to create one.`);
  const g = game || (games.length === 1 ? games[0] : null);
  if (!g) throw new Error(`Several adapters (${games.join(", ")}): pick one with --game <name>.`);
  if (!games.includes(g)) throw new Error(`No adapter "${g}". Adapters: ${games.join(", ")}.`);
  const adapter = require(path.join(adaptersDir(root), g));
  adapter._game = g;
  return adapter;
}

const appRoot = (root, adapter) => path.resolve(root, adapter.appRoot || ".");

module.exports = { findRoot, botsDir, adaptersDir, listGames, loadAdapter, appRoot };
