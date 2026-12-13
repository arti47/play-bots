/* lib/explore.js — play-bots explore: a bot taps around the app at random, with no task, and maps
   every screen it reaches. It finds what nobody wrote a test for: page errors, dead ends, screens
   wider than the phone, taps that do nothing, slow taps, links that leave the app — and, from the
   map, how many taps each screen takes from the start and which screens it never reached.
   Game-neutral: it reads only the screen (core/ux/observe.js), never test tags or app code.

     play-bots explore [options]          explore, write bots/reports/explore/index.html
       --walks N      separate walks, each from a fresh launch (default 8; --quick 3)
       --taps N       taps per walk (default 80; --quick 30)
       --quick        fixed seeds, short walks (a stable gate)
       --seed N       base seed (walk k uses N + k×7919); replays a whole exploration
       --regressions  replay the walks saved in bots/regressions.json
       --parallel N   walks at once (default 3)
       --game g  --root dir  --out dir  --quiet

   Adapter (all optional): explore: { avoid: [regex], screens: [names], maxTaps, slowMs, text },
   plus the ux block's screen config (route, dialog, nav, ends, accept) and ux.screens.
   Exit: 0 clean · 1 a fail finding (page error, dead end, sideways scroll) · 2 bad input. */
const fs = require("fs");
const path = require("path");
const { serve, launch, seedScript } = require("../core/env");
const { rng } = require("../core/rng");
const OBSERVE = require("../core/ux/observe");
const { checkScreen } = require("../core/ux/checks");
const project = require("./project");
const regress = require("./regress");
const P = require("./page");

const KIND = {
  error: ["fail", "A page error"],
  "dead-end": ["fail", "No way on from this screen"],
  overflow: ["fail", "The screen scrolls sideways"],
  "dead-tap": ["note", "A control that changed nothing (twice) — often fine (tapping what's already chosen), sometimes a missing response"],
  slow: ["warn", "A tap took too long to settle"],
  "off-site": ["note", "A control leaves the app"],
  deep: ["note", "A screen took many taps to reach (the fewest any walk used — a shorter way may exist)"],
  unreached: ["warn", "A screen the adapter lists was never reached"],
};
const AVOID = [/^(sign|log) ?out$/i];
// What a tap can change, without focus (a tapped button takes focus and changes nothing else).
const HASH = () => [document.title, location.href, document.body.innerText.length, document.querySelectorAll("*").length, [...document.querySelectorAll("input,select,textarea")].map((e) => e.value + (e.checked ? 1 : 0)).join("|")].join("·");
const WORDS = ["Ash", "the old mill", "Hello", "42", "a long name that goes on and on and on", "Ýrsa", "<b>bold</b>", " "];

function opt(argv, name, def) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def; }
const has = (argv, f) => argv.includes(f);

// One walk: a fresh launch, then `taps` random taps (untried controls first).
async function walk({ browser, url, adapter, seed, taps, outDir, n, setup }) {
  const ux = adapter.ux || {}, ex = adapter.explore || {};
  const r = rng(seed);
  const context = await browser.newContext({ viewport: adapter.viewport || { width: 390, height: 844 }, serviceWorkers: "block", reducedMotion: "reduce" });
  const page = await context.newPage();
  context.on("page", (p) => { if (p !== page) p.close().catch(() => {}); });
  if (adapter.blockRoutes) for (const pat of adapter.blockRoutes) await page.route(pat, (rt) => rt.abort());
  await page.addInitScript(seedScript(seed));
  if (setup && adapter.initScript) await page.addInitScript(adapter.initScript(adapter.modes[0]));
  if (ux.initScript) await page.addInitScript(ux.initScript);
  await page.addInitScript(OBSERVE);
  page.on("dialog", (d) => (r.chance(0.5) ? d.accept() : d.dismiss()).catch(() => {}));
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push("console: " + m.text()); });
  const cfg = { route: ux.route || (adapter.drive && adapter.drive.route) || null, nav: ux.nav, help: ux.help, dialog: ux.dialog, screen: ux.screen, result: ux.result };
  const home = url + (adapter.entry || "/index.html");
  await page.goto(home, { waitUntil: "load" });
  await page.evaluate(() => window.__ux.settle(200, 4000)).catch(() => {});
  const avoid = AVOID.concat((ex.avoid || []).map((x) => (x instanceof RegExp ? x : new RegExp(x, "i"))));
  const findings = [], edges = [], screens = {}, tried = new Map(), dead = new Map(), log = [];
  const ring = [], keep = new Set();
  const shotDir = path.join(outDir, "shots"); fs.mkdirSync(shotDir, { recursive: true });
  const seen = new Set();
  const add = (kind, screen, detail) => {
    const key = kind + "|" + screen + "|" + String(detail).slice(0, 80);
    if (seen.has(key)) return; seen.add(key);
    ring.forEach((x) => keep.add(x.shot));
    findings.push({ kind, sev: KIND[kind][0], message: KIND[kind][1], screen, detail, walk: n, seed, step: log.length, trail: ring.slice() });
  };
  // Counts in a screen's name ("Skills 3", a badge) don't make it another screen.
  const snap = () => page.evaluate((c) => window.__ux.snapshot(c), cfg).then((x) => { x.signature = x.signature.replace(/\s*\d+(?=\s*(›|$))/g, "").replace(/\d+/g, "#"); return x; });
  let s = await snap(), start = s.signature;
  for (let step = 1; step <= taps; step++) {
    const sig = s.signature;
    const sc = screens[sig] || (screens[sig] = { visits: 0, shot: null, controls: 0, firstStep: step });
    sc.visits++; sc.controls = s.controls.length;
    const file = path.join(shotDir, `w${n}-${String(step).padStart(3, "0")}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    const rel = path.relative(outDir, file);
    if (!sc.shot) { sc.shot = rel; keep.add(rel); }
    ring.push({ shot: rel, label: sig });
    if (ring.length > 8) { const old = ring.shift(); if (!keep.has(old.shot)) fs.rmSync(path.join(outDir, old.shot), { force: true }); }
    // Screen checks that need no persona: a dead end, sideways scroll.
    // (A dialog you can close is not a dead end: closing it is the way on.)
    const closable = s.dialog && s.controls.some((c) => c.close && !c.disabled);
    for (const f of checkScreen(s, { checks: {} }, ux, {})) if ((f.kind === "dead-end" && !closable) || f.kind === "overflow") add(f.kind, sig, f.detail);
    const cands = s.controls.filter((c) => !c.disabled && !c.current && (c.label || c.field) && !avoid.some((re) => re.test(c.label || "")));
    if (!cands.length) {   // stuck: note it, then start again from a fresh launch of the app
      add("dead-end", sig, "Nothing on screen can be tapped");
      await page.goto(home, { waitUntil: "load" }).catch(() => {}); await page.evaluate(() => window.__ux.settle(200, 4000)).catch(() => {});
      s = await snap(); edges.push({ from: sig, to: s.signature, label: "(restart)" }); continue;
    }
    // Untried controls first; Escape now and then (a person backing out).
    let pick = null;
    if (r.chance(0.05)) { log.push({ step, from: sig, key: "Escape" }); await page.keyboard.press("Escape").catch(() => {}); }
    else {
      pick = r.weighted(cands.map((c) => ({ c, w: tried.has(sig + "|" + c.label) ? 1 : 6 }))).c;
      const k = sig + "|" + pick.label; tried.set(k, (tried.get(k) || 0) + 1);
      const h0 = await page.evaluate(HASH);
      const t0 = Date.now();
      const box = await page.evaluate((i) => window.__ux.tapAt(i), pick.i).catch(() => null);
      if (box) {
        if (pick.field) {
          const kind = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); const f = e && e.closest("select, input, textarea"); if (!f) return null; if (f.tagName === "SELECT") { const opts = [...f.options].filter((o) => !o.disabled); if (opts.length) { f.value = opts[Math.floor(Math.random() * opts.length)].value; f.dispatchEvent(new Event("input", { bubbles: true })); f.dispatchEvent(new Event("change", { bubbles: true })); } return "select"; } return f.type || "text"; }, [box.x, box.y]).catch(() => null);
          if (kind && kind !== "select") {
            await page.mouse.click(box.x, box.y).catch(() => {});
            if (!/checkbox|radio|range|color|file|submit|button/.test(kind)) await page.keyboard.type(kind === "number" ? String(r.int(0, 99)) : (ex.text || WORDS)[r.int(0, (ex.text || WORDS).length - 1)]).catch(() => {});
          }
        } else await page.mouse.click(box.x, box.y).catch(() => {});
      }
      await page.evaluate(() => window.__ux.settle(150, 4000)).catch(() => {});
      const ms = Date.now() - t0;
      log.push({ step, from: sig, tap: pick.label || "(" + pick.tag + ")" });
      if (ms > (ex.slowMs || 3500)) add("slow", sig, `"${pick.label}" took ${(ms / 1000).toFixed(1)} s to settle`);
      const h1 = await page.evaluate(HASH).catch(() => h0);
      if (h0 === h1 && !pick.field) { const d = (dead.get(k) || 0) + 1; dead.set(k, d); if (d === 2) add("dead-tap", sig, `"${pick.label}" (${pick.tag}) changed nothing, twice`); }
      else dead.set(k, -99);
    }
    // Left the app? Note it and come back.
    if (!page.url().startsWith(url)) { add("off-site", sig, `"${pick && pick.label}" opened ${page.url().slice(0, 80)}`); await page.goto(home, { waitUntil: "load" }).catch(() => {}); await page.evaluate(() => window.__ux.settle(200, 4000)).catch(() => {}); }
    while (errors.length) add("error", sig, errors.shift() + (pick ? `  (after tapping "${pick.label}")` : ""));
    s = await snap().catch(async () => { await page.goto(home, { waitUntil: "load" }); return snap(); });
    edges.push({ from: sig, to: s.signature, label: pick ? pick.label : "Escape" });
  }
  // Clear the pictures nobody needs (the ring); keep first sightings and finding trails.
  for (const x of ring) if (!keep.has(x.shot)) fs.rmSync(path.join(outDir, x.shot), { force: true });
  await context.close();
  return { n, seed, setup, start, screens, edges, findings, log };
}

// Fewest taps from any walk's start to each screen (breadth-first over the screen map).
function depths(walks) {
  const adj = new Map();
  for (const w of walks) for (const e of w.edges) { if (!adj.has(e.from)) adj.set(e.from, []); adj.get(e.from).push(e); }
  const best = new Map();
  const q = [];
  for (const w of walks) if (!best.has(w.start)) { best.set(w.start, { d: 0, path: [] }); q.push(w.start); }
  while (q.length) {
    const a = q.shift(), da = best.get(a);
    for (const e of adj.get(a) || []) if (!best.has(e.to)) { best.set(e.to, { d: da.d + 1, path: da.path.concat(e.label) }); q.push(e.to); }
  }
  return best;
}

async function main(argv = process.argv.slice(2), o = {}) {
  if (has(argv, "--help") || argv[0] === "help") { console.log(fs.readFileSync(__filename, "utf8").split("*/")[0].replace(/^\/\*\s*/, "")); return 0; }
  const root = project.findRoot(opt(argv, "--root") || o.root || process.cwd());
  if (opt(argv, "--forget")) { const ok = regress.forget(root, opt(argv, "--forget")); console.log(ok ? "Removed." : "No such regression."); return ok ? 0 : 2; }
  const adapter = project.loadAdapter(root, opt(argv, "--game"));
  const ex = adapter.explore || {}, ux = adapter.ux || {};
  const quick = has(argv, "--quick");
  const say = has(argv, "--quiet") ? () => {} : (x) => console.log(x);
  const outDir = path.resolve(root, opt(argv, "--out") || path.join("bots", "reports", "explore"));
  fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
  const base = parseInt(opt(argv, "--seed", quick ? "2024" : String(Math.floor(Math.random() * 1e9))), 10);
  const taps = parseInt(opt(argv, "--taps", quick ? "30" : "80"), 10);
  let plan;
  if (has(argv, "--regressions")) plan = regress.load(root).explore.map((e) => ({ seed: e.seed, taps: e.taps, setup: e.setup, id: e.id }));
  else plan = Array.from({ length: parseInt(opt(argv, "--walks", quick ? "3" : "8"), 10) }, (_, k) => ({ seed: (base + k * 7919) >>> 0, taps, setup: k % 2 === 1 }));
  if (!plan.length) { say("No walks to play (no saved explore regressions)."); return 0; }
  const { server, url } = await serve(project.appRoot(root, adapter));
  const browser = await launch();
  const walks = new Array(plan.length);
  let next = 0;
  try {
    const worker = async () => { while (next < plan.length) { const k = next++; const p = plan[k]; walks[k] = await walk({ browser, url, adapter, seed: p.seed, taps: p.taps, outDir, n: k + 1, setup: p.setup }); walks[k].id = p.id; say(`  walk ${k + 1}: ${Object.keys(walks[k].screens).length} screens, ${walks[k].findings.filter((f) => f.sev === "fail").length} fail`); } };
    await Promise.all(Array.from({ length: Math.min(plan.length, parseInt(opt(argv, "--parallel", "3"), 10)) }, worker));
  } finally { await browser.close(); server.close(); }

  // The map: every screen, fewest taps to reach it, and what it took.
  const best = depths(walks);
  const all = {};
  for (const w of walks) for (const [sig, sc] of Object.entries(w.screens)) { const a = all[sig] || (all[sig] = { visits: 0, shot: sc.shot }); a.visits += sc.visits; }
  const findings = walks.flatMap((w) => w.findings.map((f) => ({ ...f, replay: `npx play-bots explore --seed ${w.seed} --walks 1 --taps ${plan[w.n - 1].taps}${w.setup ? " (set-up walk)" : ""}` })));
  const maxTaps = ex.maxTaps || 6;
  for (const [sig, b] of best) if (b.d > maxTaps) findings.push({ kind: "deep", sev: "warn", message: KIND.deep[1], screen: sig, detail: `${b.d} taps: ${b.path.join(" → ")}` });
  const names = ex.screens || ux.screens || [];
  for (const nm of names) if (!Object.keys(all).some((sig) => sig.toLowerCase().includes(String(nm).toLowerCase()))) findings.push({ kind: "unreached", sev: "warn", message: KIND.unreached[1], screen: nm, detail: "No walk got there — is it hidden, or behind something the bot avoids?" });
  // Accepted by the adapter (ux.accept, explore.accept).
  const acc = (ux.accept || []).concat(ex.accept || []);
  const kept = findings.filter((f) => !acc.some((a) => (a.kind || a) === f.kind && (!a.screen || new RegExp(a.screen, "i").test(f.screen || ""))));
  // Merge the same problem seen on several walks.
  const merged = new Map();
  for (const f of kept) { const k = f.kind + "|" + f.screen + "|" + String(f.detail).replace(/\s+\(after tapping.*$/, "").slice(0, 80); if (merged.has(k)) merged.get(k).count++; else merged.set(k, { ...f, count: 1 }); }
  const list = [...merged.values()].sort((a, b) => (a.sev === b.sev ? 0 : a.sev === "fail" ? -1 : b.sev === "fail" ? 1 : a.sev === "warn" ? -1 : 1));
  const fails = list.filter((f) => f.sev === "fail");
  // Every failing walk becomes a regression test (not when replaying them).
  if (!has(argv, "--regressions") && !quick) for (const w of walks) if (w.findings.some((f) => f.sev === "fail")) regress.add(root, "explore", { seed: w.seed, taps: plan[w.n - 1].taps, setup: w.setup, found: w.findings.filter((f) => f.sev === "fail").map((f) => f.message + ": " + String(f.detail).slice(0, 120)).slice(0, 3) });

  const rows = Object.entries(all).map(([sig, a]) => ({ sig, ...a, d: best.has(sig) ? best.get(sig).d : null, path: best.has(sig) ? best.get(sig).path : [] })).sort((x, y) => (x.d ?? 99) - (y.d ?? 99));
  const results = { at: new Date().toISOString(), game: adapter.name || adapter._game, base, walks: walks.map((w) => ({ n: w.n, seed: w.seed, setup: w.setup, screens: Object.keys(w.screens).length, log: w.log })), screens: rows.map(({ sig, visits, d, path: p }) => ({ screen: sig, visits, taps: d, path: p })), findings: list.map(({ trail, ...f }) => f) };
  fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify(results, null, 1));
  const html = P.frame(`Explore — ${results.game}`, `<h1>Free exploration — ${P.esc(results.game)}</h1>
<p>${P.esc(results.at)} · ${walks.length} walks × ${taps} taps · base seed ${base} (replay: <code>npx play-bots explore --seed ${base}</code>)</p>
<p><span class="big">${rows.length}</span> screens reached · <b>${fails.length}</b> fail · <b>${list.filter((f) => f.sev === "warn").length}</b> warn</p>
<section><h2>Findings</h2>${list.map((f) => P.card({ ...f, where: f.screen })).join("") || "<p>None.</p>"}</section>
<section><h2>Screens, nearest first</h2><table><tr><th>screen</th><th>taps from start</th><th>visits</th><th>how</th><th></th></tr>${rows.map((x) => `<tr class="${x.d != null && x.d > maxTaps ? "meh" : ""}"><td>${P.esc(x.sig)}</td><td>${x.d ?? "–"}</td><td>${x.visits}</td><td><small>${P.esc(x.path.join(" → "))}</small></td><td>${x.shot ? `<a href="${P.esc(x.shot)}">picture</a>` : ""}</td></tr>`).join("")}</table></section>`);
  fs.writeFileSync(path.join(outDir, "index.html"), html);
  const worse = quick || has(argv, "--regressions") ? [] : require("./trends").record(root, "explore", { at: results.at, screens: rows.length, fails: fails.length, warns: list.filter((f) => f.sev === "warn").length });
  if (worse.length) say(require("./trends").say(worse));
  say(`\n${rows.length} screens · ${fails.length} fail · ${list.filter((f) => f.sev === "warn").length} warn\n` + list.slice(0, 12).map((f) => `  ${f.sev === "fail" ? "✗" : f.sev === "warn" ? "!" : "·"} ${f.message} — ${f.screen}: ${String(f.detail).slice(0, 140)}${f.count > 1 ? ` (×${f.count})` : ""}`).join("\n") + `\nReport: ${path.relative(process.cwd(), path.join(outDir, "index.html"))}`);
  return fails.length ? 1 : 0;
}

module.exports = { main, walk, depths };
