/* lib/run.js — play the app with bots and write a report (npx play-bots run …).
     play-bots run                        full campaigns, every mode, fresh seeds
     play-bots run --quick                one short session per mode, fixed seeds (the adapter's quickModes if it has them)
     play-bots run --modes solo,p3-gm     only these modes
     play-bots run --seed 1234            replay: the same seed gives the same game
     play-bots run --base 757277571       replay a whole run (every mode's seed derives from the base the report prints)
     play-bots run --sessions 5           campaign length (sessions in a row, heroes carried over)
     play-bots run --game <name>          which adapter (bots/adapters/<name>; needed only when there are several)
     play-bots run --parallel 4           modes played at once (default 4 quick, 2 full)
     play-bots run --tabs                 only the phone-each modes (adapter.network(mode) set)
     play-bots run --latency 200,600      network delay for the phone-each modes, in ms (min,max)
     play-bots run --no-offline           don't drop a phone off the network mid-scene
     play-bots run --root <dir>           the project folder (default: nearest package.json)
     play-bots run --strict-coverage      also fail when a checked rule's check never ran, or the rules inventory is missing or invalid
   Report: bots/reports/latest/index.html (+ results.json, coverage.json). Exit code 1 if any mode fails. */
const path = require("path");
const fs = require("fs");
const { serve } = require("../core/env");
const { runAll } = require("../core/runner");
const report = require("../core/report");
const project = require("./project");
const coverage = require("../core/coverage");

function args(argv) {
  const a = { quick: false, modes: null, seed: null, sessions: null, game: null, out: null, quiet: false, parallel: null, base: null, tabs: false, latency: null, offline: true, root: null, strictCoverage: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === "--quick") a.quick = true;
    else if (k === "--quiet") a.quiet = true;
    else if (k === "--modes") { a.modes = v.split(","); i++; }
    else if (k === "--seed") { a.seed = parseInt(v, 10); i++; }
    else if (k === "--sessions") { a.sessions = parseInt(v, 10); i++; }
    else if (k === "--game") { a.game = v; i++; }
    else if (k === "--out") { a.out = v; i++; }
    else if (k === "--parallel") { a.parallel = parseInt(v, 10); i++; }
    else if (k === "--base") { a.base = parseInt(v, 10); i++; }
    else if (k === "--root") { a.root = v; i++; }
    else if (k === "--tabs") a.tabs = true;
    else if (k === "--strict-coverage") a.strictCoverage = true;
    else if (k === "--no-offline") a.offline = false;
    else if (k === "--latency") { a.latency = v.split(",").map(Number); if (a.latency.length === 1) a.latency.push(a.latency[0]); i++; }
  }
  return a;
}

async function main(argv = process.argv.slice(2)) {
  const a = args(argv);
  const root = project.findRoot(a.root || process.cwd());
  const adapter = project.loadAdapter(root, a.game);
  const modes = a.modes || (a.tabs ? adapter.modes.filter((m) => adapter.network && adapter.network(m)) : a.quick && adapter.quickModes ? adapter.quickModes : adapter.modes);
  const bad = modes.filter((m) => !adapter.modes.includes(m));
  if (bad.length) throw Object.assign(new Error(`Unknown mode(s): ${bad.join(", ")}. Modes: ${adapter.modes.join(", ")}`), { exitCode: 2 });
  // Fixed seeds in quick runs (stable gate); fresh seeds otherwise. --seed pins every mode.
  const base = a.seed ?? a.base ?? (a.quick ? 1000 : Math.floor(Math.random() * 1e9));
  const seedFor = (m) => (a.seed != null ? a.seed : base + adapter.modes.indexOf(m) * 7919);
  const opts = { quick: a.quick, ...(a.quick ? adapter.quick : adapter.full) };
  if (a.sessions) opts.sessions = a.sessions;
  if (a.latency) opts.latency = a.latency;
  if (!a.offline) opts.offline = false;
  const outDir = path.resolve(a.out || path.join(project.botsDir(root), "reports", "latest"));
  fs.rmSync(outDir, { recursive: true, force: true });
  const { server, url } = await serve(project.appRoot(root, adapter));
  let results;
  try {
    results = await runAll({ adapter, modes, seedFor, opts, baseUrl: url, outDir, root, parallel: a.parallel || (a.quick ? 4 : 2), onMode: (r) => { if (!a.quiet) console.log(`  … ${r.mode}: ${r.pass ? "pass" : "FAIL"} (${(r.ms / 1000).toFixed(1)}s)`); } });
  } finally { server.close(); }
  const cover = coverage.summarize(adapter.rules, results);
  const file = report.write(results, outDir, { game: adapter.name, title: `${adapter.name} bot run`, cmd: "npx play-bots run", cover });
  // --strict-coverage: a run that proves less than its inventory claims fails.
  const coverageFails = a.strictCoverage && (!cover.inventory || cover.idle.length > 0 || cover.problems.length > 0 || cover.unknown.length > 0);
  if (!a.quiet) {
    console.log(report.terminal(results, { game: adapter.name, seedNote: a.seed != null ? `seed ${a.seed}` : a.quick ? "fixed seeds" : `seeds from base ${base} (replay: --base ${base})` }));
    console.log(coverage.terminal(cover) + (coverageFails ? "\nCOVERAGE FAILED (--strict-coverage)" : ""));
    console.log(`Report: ${path.relative(process.cwd(), file)}`);
  }
  return { results, file, cover, coverageFails };
}

module.exports = { main };
