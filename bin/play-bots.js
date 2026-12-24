#!/usr/bin/env node
/* play-bots — bots that play your tabletop-RPG web app through its real screens.
     play-bots init [--game <name>] [--update] [--main] [--no-install]   set up this project
     play-bots run [options]                                    play every mode and write a report (play-bots run --help)
     play-bots mutate [options]                                 plant each of the adapter's mutants and check the referee catches it (play-bots mutate --help)
     play-bots explore [options]                                a bot taps around at random and maps every screen (play-bots explore --help)
     play-bots health [options]                                 old saves, a new version mid-game, many sessions, speed + offline (play-bots health --help)
     play-bots rules [options]                                  dice fairness, rulebook examples, edge values, random states, planted number changes (play-bots rules --help)
    play-bots ui [options]                                     approved pictures of every screen, odd screens, longer text, consistency (play-bots ui --help)
     play-bots understand [options]                             does a beginner know what to do on every screen? fixed checks + two AI beginners (play-bots understand --help)
    play-bots trends [--strict]                                every check's numbers over time, from bots/history/ (play-bots trends --help)
     play-bots drive <step> …                                   the AI player's one-beat-at-a-time driver (play-bots drive help)
     play-bots ux [options]                                     the UX bots: personas play your tasks; where do people get stuck? (play-bots ux help)
     play-bots ux drive <step> …                                the AI stranger's screen-only driver (play-bots ux drive help)
     play-bots latest                                           on a #main pin: install the newest main (init --main runs it before tests)
     play-bots doctor                                           check the browser, the adapter and the app folder
     play-bots version */
const path = require("path");
const PKG = require("../package.json");

async function doctor(argv) {
  const fs = require("fs");
  const project = require("../lib/project");
  const { chromiumPath } = require("../core/env");
  const root = project.findRoot(process.cwd());
  const ok = (b, s) => console.log(`${b ? "✓" : "✗"} ${s}`);
  ok(true, `play-bots ${PKG.version} · project ${root}`);
  const bin = chromiumPath();
  ok(!!bin, bin ? `Chromium: ${bin}` : "Chromium not found — set CHROMIUM_BIN or install a Playwright browser");
  let adapter = null;
  try { const gi = argv.indexOf("--game"); adapter = project.loadAdapter(root, gi >= 0 ? argv[gi + 1] : null); ok(true, `adapter ${adapter._game}: ${adapter.modes.length} modes (${adapter.modes.join(", ")})`); }
  catch (e) { ok(false, e.message); }
  if (adapter) {
    const appDir = project.appRoot(root, adapter);
    const entry = path.join(appDir, (adapter.entry || "/index.html").replace(/^\//, ""));
    ok(fs.existsSync(entry), `app entry ${path.relative(root, entry) || entry}`);
    const cov = require("../core/coverage");
    if (!adapter.rules) ok(false, "no rules inventory (adapter.rules) — the report can't say which rules the referee checks");
    else { const p = cov.validate(adapter.rules); const by = (st) => adapter.rules.filter((r) => r.status === st).length;
      ok(!p.length, `rules inventory: ${adapter.rules.length} rules (${by("checked")} checked · ${by("manual")} manual · ${by("gap")} gaps)${p.length ? " — " + p.slice(0, 3).join("; ") : ""}`); }
    ok(!!(adapter.mutants && adapter.mutants.length), adapter.mutants && adapter.mutants.length ? `${adapter.mutants.length} mutants (npx play-bots mutate)` : "no mutants (adapter.mutants) — nothing proves the referee catches bugs");
    const ux = adapter.ux;
    ok(!!(ux && ux.tasks && ux.tasks.length), ux && ux.tasks && ux.tasks.length ? `UX bots: ${ux.tasks.length} tasks (${ux.tasks.map((t) => t.id).join(", ")})${ux.jargon ? ` · ${ux.jargon.length} jargon words` : ""} — npm run bots:ux` : "no UX tasks (adapter.ux.tasks) — the UX bots can't check whether people get stuck");
    const ui = adapter.ui;
    ok(!!(ui && ui.screens && ui.screens.length), ui && ui.screens && ui.screens.length ? `UI checks: ${ui.screens.length} screens — npm run bots:ui (approve with npx play-bots ui --approve)` : "no UI screens (adapter.ui.screens) — no approved pictures, odd-screen or longer-text checks");
    { const un = adapter.understand || {}, sc = un.screens || (ui && ui.screens) || []; ok(sc.length > 0, sc.length ? `understanding: ${sc.length} screens${un.screens ? "" : " (from the UI block)"}${sc.some((s) => s.truth) ? "" : " — no `truth` yet"} — npm run bots:understand` : "no screens for the understanding checks (adapter.understand.screens or adapter.ui.screens)"); }
    let axe = true; try { require.resolve("axe-core/axe.min.js"); } catch (_) { axe = false; }
    ok(axe, axe ? "axe-core (accessibility checks)" : "axe-core not installed — npm install (accessibility checks skipped)");
    for (const m of adapter.modes.filter((x) => adapter.network && adapter.network(x)).slice(0, 1)) {
      const net = adapter.network(m);
      if (net.rulesFile) ok(fs.existsSync(path.resolve(root, net.rulesFile)), `security rules ${net.rulesFile} (phone-each modes)`);
    }
  }
  return 0;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === "run") {
    if (rest.includes("--help") || rest.includes("-h")) { console.log(require("fs").readFileSync(require.resolve("../lib/run.js"), "utf8").split("*/")[0].replace(/^\/\*\s*/, "")); return 0; }
    const { results, coverageFails } = await require("../lib/run").main(rest);
    return results.every((r) => r.pass) && !coverageFails ? 0 : 1;
  }
  if (cmd === "mutate") {
    if (rest.includes("--help") || rest.includes("-h")) { console.log(require("fs").readFileSync(require.resolve("../lib/mutate.js"), "utf8").split("*/")[0].replace(/^\/\*\s*/, "")); return 0; }
    return require("../lib/mutate").main(rest);
  }
  if (cmd === "explore") return require("../lib/explore").main(rest);
  if (cmd === "health") return require("../lib/health").main(rest);
  if (cmd === "rules") return require("../lib/rules").main(rest);
  if (cmd === "ui") return require("../lib/ui").main(rest);
  if (cmd === "understand") return require("../lib/understand").main(rest);
  if (cmd === "trends") return require("../lib/trends").main(rest);
  if (cmd === "drive") return require("../lib/drive").main(rest);
  if (cmd === "ux") return require("../lib/ux").main(rest);
  if (cmd === "init") return require("../lib/init").main(rest);
  if (cmd === "latest") return require("../lib/latest").main(rest);
  if (cmd === "doctor") return doctor(rest);
  if (cmd === "version" || cmd === "--version" || cmd === "-v") { console.log(PKG.version); return 0; }
  console.log(require("fs").readFileSync(__filename, "utf8").split("*/")[0].replace(/^#!.*\n\/\*\s*/, ""));
  return cmd && cmd !== "help" && cmd !== "--help" ? 2 : 0;
}

main().then((c) => process.exit(c || 0)).catch((e) => { console.error(e.exitCode ? e.message : "FATAL " + (e.stack || e.message)); process.exit(e.exitCode || 2); });
