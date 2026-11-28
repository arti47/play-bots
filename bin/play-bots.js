#!/usr/bin/env node
/* play-bots — bots that play your tabletop-RPG web app through its real screens.
     play-bots init [--game <name>] [--update] [--main] [--no-install]   set up this project
     play-bots run [options]                                    play every mode and write a report (play-bots run --help)
     play-bots drive <step> …                                   the AI player's one-beat-at-a-time driver (play-bots drive help)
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
    const { results } = await require("../lib/run").main(rest);
    return results.every((r) => r.pass) ? 0 : 1;
  }
  if (cmd === "drive") return require("../lib/drive").main(rest);
  if (cmd === "init") return require("../lib/init").main(rest);
  if (cmd === "latest") return require("../lib/latest").main(rest);
  if (cmd === "doctor") return doctor(rest);
  if (cmd === "version" || cmd === "--version" || cmd === "-v") { console.log(PKG.version); return 0; }
  console.log(require("fs").readFileSync(__filename, "utf8").split("*/")[0].replace(/^#!.*\n\/\*\s*/, ""));
  return cmd && cmd !== "help" && cmd !== "--help" ? 2 : 0;
}

main().then((c) => process.exit(c || 0)).catch((e) => { console.error(e.exitCode ? e.message : "FATAL " + (e.stack || e.message)); process.exit(e.exitCode || 2); });
