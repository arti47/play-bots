/* lib/regress.js — every bug a bot finds becomes a test. A failing run (fresh seeds) or a failing
   exploration walk is saved to bots/regressions.json (committed): the seed that showed it, the
   command, what was found and when. `play-bots run --regressions` / `play-bots explore
   --regressions` replay them; a quick run (`run --quick`) replays the run entries too, so a fixed
   bug can't come back quietly. An entry stays until the owner removes it (`--forget <id>`).

   A seed replays the same game only while the app uses its randomness in the same order; after a
   big change a replay plays a slightly different game — still a useful test, not a proof. */
const fs = require("fs");
const path = require("path");
const project = require("./project");

const file = (root) => path.join(project.botsDir(root), "regressions.json");

function load(root) {
  try { const j = JSON.parse(fs.readFileSync(file(root), "utf8")); return { run: j.run || [], explore: j.explore || [] }; }
  catch (_) { return { run: [], explore: [] }; }
}

function save(root, data) {
  fs.mkdirSync(path.dirname(file(root)), { recursive: true });
  fs.writeFileSync(file(root), JSON.stringify(data, null, 1) + "\n");
}

// Add one entry (kind "run" | "explore"); the same seed and mode/walk is kept once. Returns its id.
function add(root, kind, entry) {
  const data = load(root);
  const key = kind === "run" ? `${entry.mode}@${entry.seed}` : `walk@${entry.seed}`;
  const old = data[kind].find((e) => e.key === key);
  if (old) { old.lastSeen = new Date().toISOString().slice(0, 10); old.found = entry.found; save(root, data); return old.id; }
  const id = `${kind === "run" ? "r" : "x"}${String(data[kind].length + 1).padStart(3, "0")}`;
  data[kind].push({ id, key, ...entry, added: new Date().toISOString().slice(0, 10) });
  save(root, data);
  return id;
}

function forget(root, id) {
  const data = load(root);
  const before = data.run.length + data.explore.length;
  data.run = data.run.filter((e) => e.id !== id); data.explore = data.explore.filter((e) => e.id !== id);
  save(root, data);
  return before !== data.run.length + data.explore.length;
}

module.exports = { file, load, save, add, forget };
