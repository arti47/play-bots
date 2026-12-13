/* lib/trends.js — is the app getting better or worse? Every check command (run, explore, health,
   rules, ui, ux) adds a line of numbers to bots/history/<part>.json (committed — the owner's choice,
   2026-12-13); after a run it says which numbers got worse since the last run. `play-bots trends`
   draws them all on one page: a line per number, latest vs previous vs best, worse ones marked.

     play-bots trends [--strict] [--out dir] [--root dir]
       --strict   exit 1 when the latest run of any part is worse than the one before

   Quick runs (the gate inside npm test) don't add lines: history is for runs someone chose to make.
   A number's good direction comes from its name (ease, screens, same, exercised, pass… go up;
   everything else — fails, warns, taps, seconds, ms, MB… — goes down). */
const fs = require("fs");
const path = require("path");
const project = require("./project");
const P = require("./page");

const UP = /^(ease|screens|same|exercised|pass|passed|done|reached)(\b|[A-Z:_])|^ease:/;
// How much was run, not how well: never "worse".
const NEUTRAL = new Set(["modes", "sessions", "pictures", "rules", "walks"]);
const better = (name) => (UP.test(name) ? 1 : -1);
const file = (root, part) => path.join(project.botsDir(root), "history", part + ".json");
const read = (root, part) => { try { return JSON.parse(fs.readFileSync(file(root, part), "utf8")); } catch (_) { return []; } };
const nums = (e) => Object.entries(e).filter(([k, v]) => k !== "at" && typeof v === "number");

// Add one line (numbers only, plus `at`); returns the lines that got worse since the previous one.
function record(root, part, entry, { keep = 200 } = {}) {
  const hist = read(root, part);
  const prev = hist[hist.length - 1] || null;
  const line = { at: entry.at || new Date().toISOString(), ...Object.fromEntries(nums(entry).map(([k, v]) => [k, Math.round(v * 100) / 100])) };
  hist.push(line);
  fs.mkdirSync(path.dirname(file(root, part)), { recursive: true });
  fs.writeFileSync(file(root, part), JSON.stringify(hist.slice(-keep), null, 1) + "\n");
  return worse(prev, line);
}

// What got worse from a to b (by more than a little: 10% for times and sizes, any change for counts).
function worse(a, b) {
  if (!a) return [];
  const out = [];
  for (const [k, v] of nums(b)) {
    const w = a[k]; if (typeof w !== "number" || w === v || NEUTRAL.has(k)) continue;
    const dir = better(k), d = v - w;
    const timeish = /ms|seconds|MB|KB|bytes|heap|load|fcp|storage|perSession/i.test(k);
    if (d * dir < 0 && (!timeish || Math.abs(d) > Math.abs(w) * 0.1)) out.push({ k, was: w, now: v });
  }
  return out;
}
const say = (list) => (list.length ? "Worse since the last run: " + list.map((x) => `${x.k} ${x.was} → ${x.now}`).join(" · ") : "");

const spark = (vals, mark) => {
  if (vals.length < 2) return "";
  const w = 140, h = 30, lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const pts = vals.map((v, i) => `${Math.round((i / (vals.length - 1)) * w)},${Math.round(h - 3 - ((v - lo) / span) * (h - 6))}`).join(" ");
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${pts}" fill="none" stroke="${mark ? "#c0392b" : "#1a5fb4"}" stroke-width="2"/></svg>`;
};

function main(argv = process.argv.slice(2), o = {}) {
  if (argv.includes("--help")) { console.log(fs.readFileSync(__filename, "utf8").split("*/")[0].replace(/^\/\*\s*/, "")); return 0; }
  const i = argv.indexOf("--root"); const root = project.findRoot(i >= 0 ? argv[i + 1] : o.root || process.cwd());
  const j = argv.indexOf("--out"); const outDir = path.resolve(root, j >= 0 ? argv[j + 1] : path.join("bots", "reports", "trends"));
  const dir = path.join(project.botsDir(root), "history");
  const parts = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort() : [];
  if (!parts.length) { console.log("No history yet (bots/history/). Run a check (npm run bots, bots:ux, bots:ui, bots:rules, bots:explore, bots:health) first."); return 0; }
  let anyWorse = false; const lines = [];
  const sections = parts.map((part) => {
    const h = read(root, part); if (!h.length) return "";
    const last = h[h.length - 1], prev = h[h.length - 2] || null;
    const bad = new Set(worse(prev, last).map((x) => x.k));
    if (bad.size) { anyWorse = true; lines.push(`  ${part}: ` + say(worse(prev, last)).replace("Worse since the last run: ", "")); }
    const keys = [...new Set(h.flatMap((e) => nums(e).map(([k]) => k)))];
    const rows = keys.map((k) => { const vals = h.map((e) => e[k]).filter((v) => typeof v === "number"); const best = better(k) > 0 ? Math.max(...vals) : Math.min(...vals); return `<tr class="${bad.has(k) ? "bad" : ""}"><td>${P.esc(k)} <small>${better(k) > 0 ? "↑ good" : "↓ good"}</small></td><td><b>${last[k] ?? "–"}</b></td><td>${prev && prev[k] != null ? prev[k] : "–"}</td><td>${best}</td><td>${spark(vals.slice(-30), bad.has(k))}</td></tr>`; }).join("");
    return `<section><h2>${P.esc(part)} <small>${h.length} runs · latest ${P.esc(String(last.at).slice(0, 16))}</small></h2><table><tr><th>number</th><th>latest</th><th>before</th><th>best</th><th>last 30 runs</th></tr>${rows}</table></section>`;
  }).join("");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "index.html"), P.frame("Trends", `<h1>Trends</h1><p>From <code>bots/history/</code>. Red: worse than the run before.</p>${sections}`));
  console.log((anyWorse ? "Worse since the run before:\n" + lines.join("\n") : "Nothing worse than the run before.") + `\nReport: ${path.relative(process.cwd(), path.join(outDir, "index.html"))}`);
  return anyWorse && argv.includes("--strict") ? 1 : 0;
}

module.exports = { main, record, worse, say, read };
