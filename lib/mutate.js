/* lib/mutate.js — prove the referee catches bugs (npx play-bots mutate …).
     play-bots mutate                    every mutant in adapter.mutants, each played on its modes (fixed seeds)
     play-bots mutate --only <id,id>     just these mutants
     play-bots mutate --game <name>      which adapter
     play-bots mutate --parallel 4       modes played at once per mutant
   A mutant plants one bug in one app file as it is served: { id, rule, file, find, replace, modes? }.
   `file` is the path the browser requests (relative to the app root), `find` text that must occur in
   it, `replace` the broken version, `rule` the inventory rule it breaks, `modes` where it shows up
   (default: the adapter's quickModes). The file on disk is never changed.
   A mutant is caught when the run fails with a rules / invariant / consistency finding; it is stale
   when `find` is not in the file any more. Exit code 1 if any mutant is missed or stale.
   Report: bots/reports/mutants/index.html (+ mutants.json). */
const path = require("path");
const fs = require("fs");
const { serve } = require("../core/env");
const { runAll } = require("../core/runner");
const project = require("./project");

const CATCH_TYPES = new Set(["rules", "invariant", "consistency"]);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function args(argv) {
  const a = { only: null, game: null, parallel: 4, root: null, quiet: false, out: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === "--only") { a.only = v.split(","); i++; }
    else if (k === "--game") { a.game = v; i++; }
    else if (k === "--parallel") { a.parallel = parseInt(v, 10); i++; }
    else if (k === "--root") { a.root = v; i++; }
    else if (k === "--out") { a.out = v; i++; }
    else if (k === "--quiet") a.quiet = true;
  }
  return a;
}

// Play one mutant; returns { id, rule, status: caught|missed|stale, by, modes }.
async function playMutant({ adapter, m, url, outDir, root, parallel }) {
  const modes = m.modes || adapter.quickModes || adapter.modes;
  const mutant = { file: m.file, find: m.find, replace: m.replace, applied: 0 };
  const seedFor = (mode) => 1000 + adapter.modes.indexOf(mode) * 7919;
  const opts = { quick: true, ...adapter.quick };
  const results = await runAll({ adapter, modes, seedFor, opts, baseUrl: url, outDir: path.join(outDir, m.id), root, parallel, mutant });
  if (!mutant.applied) return { id: m.id, rule: m.rule || "", status: "stale", by: `"${m.find}" is not in ${m.file} any more`, modes };
  const hits = results.flatMap((r) => r.findings.filter((f) => CATCH_TYPES.has(f.type)).map((f) => ({ ...f, mode: r.mode })));
  if (!hits.length) return { id: m.id, rule: m.rule || "", status: "missed", by: results.some((r) => !r.pass) ? "the run failed, but only with stalls or errors — no rules check noticed" : "every mode played clean", modes };
  const onRule = hits.find((f) => m.rule && f.rule === m.rule) || hits[0];
  return { id: m.id, rule: m.rule || "", status: "caught", by: `${onRule.mode}: ${onRule.type}: ${onRule.message}`, onRule: !!(m.rule && onRule.rule === m.rule), modes };
}

async function main(argv = process.argv.slice(2)) {
  const a = args(argv);
  const root = project.findRoot(a.root || process.cwd());
  const adapter = project.loadAdapter(root, a.game);
  const all = adapter.mutants || [];
  if (!all.length) { console.log("No mutants: add adapter.mutants ({ id, rule, file, find, replace }) to prove the referee catches bugs."); return 1; }
  const list = a.only ? all.filter((m) => a.only.includes(m.id)) : all;
  const outDir = path.resolve(a.out || path.join(project.botsDir(root), "reports", "mutants"));
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const { server, url } = await serve(project.appRoot(root, adapter));
  const out = [];
  try {
    for (const m of list) {
      const r = await playMutant({ adapter, m, url, outDir, root, parallel: a.parallel });
      out.push(r);
      if (!a.quiet) console.log(`  ${r.status === "caught" ? "✓ caught" : r.status === "stale" ? "✗ STALE " : "✗ MISSED"}  ${m.id}${m.rule ? ` (${m.rule})` : ""} — ${r.by}`);
    }
  } finally { server.close(); }
  const bad = out.filter((r) => r.status !== "caught");
  fs.writeFileSync(path.join(outDir, "mutants.json"), JSON.stringify(out, null, 2));
  fs.writeFileSync(path.join(outDir, "index.html"), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(adapter.name)} mutants</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:16px;background:#f6f1e6;color:#2a2118}@media (prefers-color-scheme:dark){body{background:#1b1713;color:#efe6d6}}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd0b8;padding:6px;text-align:left;overflow-wrap:anywhere}.caught{color:#2f6b3a}.missed,.stale{color:#9a2b1f}</style>
<h1>${esc(adapter.name)} — mutants</h1><p>${out.length - bad.length} of ${out.length} planted bugs caught.</p>
<table><thead><tr><th>Mutant</th><th>Rule</th><th>Result</th></tr></thead><tbody>${out.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.rule)}</td><td class="${r.status}"><b>${r.status}</b> — ${esc(r.by)}</td></tr>`).join("")}</tbody></table>`);
  if (!a.quiet) console.log(`\n${bad.length ? "MUTANTS FAILED" : "MUTANTS PASSED"} — ${out.length - bad.length}/${out.length} caught (${adapter.name})\nReport: ${path.relative(process.cwd(), path.join(outDir, "index.html"))}`);
  return bad.length ? 1 : 0;
}

module.exports = { main, playMutant };
