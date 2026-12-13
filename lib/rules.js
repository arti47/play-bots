/* lib/rules.js — play-bots rules: does the app follow the book? Game-neutral; the adapter's
   `rulebook` block says what to check, written from the rulebook (never from the app's code).
     dice      fairness and odds: many rolls through the real Roll button, tested against the odds
               the rules give (a die's faces, keep-lowest / keep-highest, a success chance)
     cases     the rulebook's worked examples and the edge values (a roll equal to the skill, 0 HP,
               the top of a scale…), each with the dice set first through the adapter's dice hook
     random    many random characters / states made through the screen, each checked against the
               rules that must always hold
     data      planted changes to the numbers in the game's data files (a weapon's damage, a spell's
               cost): each must be caught by a check — the quick bot set or the cases above

     play-bots rules [--only dice,cases,random,data] [--rolls N (600)] [--count N] [--mutants N] [--deep] [--seed N]
       --deep        a planted number change no case or random check notices is also played through the quick bot set
       --game g  --root dir  --out dir  --quiet

   The adapter's `rulebook` block (all parts optional):
     mode              which one-device mode to open (default: the first non-network quick mode)
     setDice           page-function source `(list) => …` setting the next dice: [[sides, value], …]
     setup(u)          run on each fresh page before a check (e.g. make a hero)
     dice:   [{ id, rule, prepare?(u), roll(u) → reading, from?: id (reuse that check's rolls), value?(reading) → number | number[],
                expect: { faces } | { dist: { value: probability } } | { p(reading), hit(reading) } }]
     cases:  [{ id, rule, kind: "example" | "edge", cite?, dice?, setup?(u), run(u) → reading,
                expect(reading) → [problems] }]
     random: [{ id, rule, rules?: [ids it also covers], count?, make(u) → reading, check(reading) → [problems] }]
     data:   [{ file, pattern: "regex with one (number) group", count? }]
   `u` gives { page, screen, tap, read, all, has, waitFor, type, choose, check, dice, go, eval, wait,
   closeDialogs }; `tap` throws when the control is missing (reported as a stall).
   Every check counts toward rules coverage under its `rule` id (adapter.rules).
   Exit: 0 clean · 1 a rules finding or a missed data mutant · 2 bad input. */
const fs = require("fs");
const path = require("path");
const { serve, launch } = require("../core/env");
const { preparePage } = require("../core/runner");
const { Screen } = require("../core/screen");
const { rng } = require("../core/rng");
const coverage = require("../core/coverage");
const project = require("./project");
const P = require("./page");

function opt(argv, name, def) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def; }
const has = (argv, f) => argv.includes(f);

// Chi-square critical value at p = 0.001 (Wilson–Hilferty), and the two-sided z for p = 0.001.
const CHI_Z = 3.09, Z_CRIT = 3.29;
const chiCrit = (df) => df * Math.pow(1 - 2 / (9 * df) + CHI_Z * Math.sqrt(2 / (9 * df)), 3);

// Goodness of fit of observed values to expected probabilities: { ok, chi, crit, table }.
function fit(values, probs) {
  const n = values.length, keys = Object.keys(probs);
  const obs = Object.fromEntries(keys.map((k) => [k, 0])); let other = 0;
  for (const v of values) { if (String(v) in obs) obs[String(v)]++; else other++; }
  let chi = 0;
  for (const k of keys) { const e = n * probs[k]; if (e > 0) chi += (obs[k] - e) ** 2 / e; }
  const df = Math.max(1, keys.length - 1), crit = chiCrit(df);
  // A face that should have come up 8+ times but never did (odds below 1 in 3,000) fails on its own.
  const never = keys.filter((k) => obs[k] === 0 && n * probs[k] >= 8);
  return { ok: other === 0 && chi <= crit && !never.length, chi: +chi.toFixed(1), crit: +crit.toFixed(1), other, never, table: keys.map((k) => ({ v: k, seen: obs[k], want: +(n * probs[k]).toFixed(1) })) };
}

// A success rate against per-roll chances: { ok, z, seen, want }.
function rate(hits, ps) {
  const want = ps.reduce((a, b) => a + b, 0), sd = Math.sqrt(ps.reduce((a, p) => a + p * (1 - p), 0)) || 1;
  const seen = hits.filter(Boolean).length, z = (seen - want) / sd;
  return { ok: Math.abs(z) <= Z_CRIT, z: +z.toFixed(2), seen, want: +want.toFixed(1) };
}

const uniform = (faces) => Object.fromEntries(Array.from({ length: faces }, (_, i) => [String(i + 1), 1 / faces]));

// What a check script works with: the page, the screen and a few verbs.
function makeU(page, adapter) {
  const R = adapter.rulebook || {};
  const screen = new Screen(page, adapter.screenMap || {});
  const must = async (what, r, name) => { if (!r.ok) throw new Error(`${what} "${name}" — ${r.why}`); return true; };
  return {
    page, screen,
    tap: async (name, o) => must("Needed", await screen.tap(name, o), name),
    type: async (name, text, o) => must("Needed field", await screen.type(name, text, o), name),
    choose: async (name, v, o) => must("Needed choice", await screen.choose(name, v, o), name),
    check: async (name, on, o) => must("Needed box", await screen.check(name, on, o), name),
    read: (name, where) => screen.read(name, where), all: (name, where) => screen.all(name, where), has: (name, where) => screen.has(name, where),
    waitFor: (name, where, ms) => screen.waitFor(name, where, ms), closeDialogs: () => screen.closeDialogs(),
    eval: (fn, arg) => page.evaluate(fn, arg), wait: (ms) => page.waitForTimeout(ms),
    async dice(list) { if (!R.setDice) throw new Error("rulebook.setDice is missing — the adapter can't set dice"); await page.evaluate(`(${R.setDice})(${JSON.stringify(list)})`); },
    async go(route) { if (!(adapter.drive && adapter.drive.goRoute)) throw new Error("adapter.drive.goRoute is missing"); await page.evaluate(`(${adapter.drive.goRoute})(${JSON.stringify(route)})`); await page.waitForTimeout(250); },
  };
}

// A fresh page in the rulebook's mode, optionally serving a mutant; setup done.
async function freshPage({ browser, adapter, url, mode, seed, mutant, setup = true }) {
  const { page, pageErrors } = await preparePage(browser, adapter, mode, seed, null, { mutant });
  await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "load" });
  await page.waitForTimeout(300);
  const u = makeU(page, adapter);
  const R = adapter.rulebook || {};
  if (setup && R.setup) await R.setup(u);
  return { page, pageErrors, u };
}

async function shot(page, outDir, name) {
  const f = path.join(outDir, "shots", name + ".png"); fs.mkdirSync(path.dirname(f), { recursive: true });
  await page.screenshot({ path: f }).catch(() => {});
  return path.relative(outDir, f);
}

// ---- dice fairness ----
async function diceChecks(ctx) {
  const { adapter, rolls, out, hits } = ctx;
  const list = (adapter.rulebook || {}).dice || [];
  const rows = [];
  for (const d of list) {
    const { page, pageErrors, u } = await freshPage(ctx);
    let values = [], readings = [];
    let err = null;
    try {
      if (d.from) readings = (ctx.readings[d.from] || []).slice();   // the same rolls as another check (no new rolling)
      else {
        if (d.prepare) await d.prepare(u);
        const n = d.rolls || rolls;
        for (let i = 0; i < n; i++) readings.push(await d.roll(u));
        ctx.readings[d.id] = readings;
      }
      for (const r of readings) { const v = d.value ? d.value(r) : r; [].concat(v).forEach((x) => values.push(x)); }
    } catch (e) { err = e.message.split("\n")[0]; }
    hits[d.rule] = (hits[d.rule] || 0) + 1;
    let res, ok;
    if (err) { res = { error: err }; ok = false; }
    else if (d.expect.faces || d.expect.dist) { res = fit(values, d.expect.dist || uniform(d.expect.faces)); ok = res.ok; }
    else { res = rate(readings.map(d.expect.hit), readings.map(d.expect.p)); ok = res.ok; }
    const pic = await shot(page, ctx.outDir, "dice-" + d.id);
    rows.push({ id: d.id, rule: d.rule, n: values.length, res, ok });
    if (!ok) out.push({ part: "dice", sev: "fail", rule: d.rule, message: err ? `Dice check "${d.id}" couldn't run` : `The dice don't follow the rules: ${d.id}`, detail: err || (res.table ? `${res.never && res.never.length ? `never came up: ${res.never.join(", ")} · ` : ""}χ² ${res.chi} (limit ${res.crit}, p 0.001) over ${values.length} rolls · ${res.table.map((t) => `${t.v}: ${t.seen}/${t.want}`).join(" · ")}${res.other ? ` · ${res.other} values outside the table` : ""}` : `${res.seen} successes, the rules expect ${res.want} (z = ${res.z})`), trail: [{ shot: pic, label: d.id }] });
    for (const e of pageErrors) out.push({ part: "dice", sev: "fail", message: "A page error", detail: e });
    await page.close();
  }
  return rows;
}

// ---- worked examples and edge values ----
async function caseChecks(ctx, { mutant = null } = {}) {
  const { adapter, out, hits } = ctx;
  const list = (adapter.rulebook || {}).cases || [];
  const rows = [];
  for (const c of list) {
    const { page, pageErrors, u } = await freshPage({ ...ctx, mutant });
    let problems = [], err = null, reading = null;
    try {
      if (c.setup) await c.setup(u);
      if (c.dice) await u.dice(c.dice);
      reading = await c.run(u);
      problems = [].concat(c.expect(reading) || []).filter(Boolean);
    } catch (e) { err = e.message.split("\n")[0]; }
    hits[c.rule] = (hits[c.rule] || 0) + 1;
    const ok = !err && !problems.length && !pageErrors.length;
    const pic = ok || mutant ? null : await shot(page, ctx.outDir, "case-" + c.id);
    rows.push({ id: c.id, rule: c.rule, kind: c.kind || "edge", cite: c.cite || "", ok, problems, err });
    if (!mutant) {
      if (err) out.push({ part: "cases", sev: "fail", rule: c.rule, message: `Couldn't play "${c.id}"`, detail: err, trail: pic ? [{ shot: pic, label: c.id }] : null });
      for (const p of problems) out.push({ part: "cases", sev: "fail", rule: c.rule, message: `${c.kind === "example" ? "Rulebook example" : "Edge case"} "${c.id}": ${p}`, detail: c.cite || "", trail: pic ? [{ shot: pic, label: c.id }] : null });
      for (const e of pageErrors) out.push({ part: "cases", sev: "fail", message: "A page error", detail: `${c.id}: ${e}` });
    }
    await page.close();
  }
  return rows;
}

// ---- random characters / states ----
async function randomChecks(ctx, { mutant = null } = {}) {
  const { adapter, out, hits } = ctx;
  const count = mutant ? Math.min(ctx.count, 20) : ctx.count;
  const list = (adapter.rulebook || {}).random || [];
  const rows = [];
  for (const r of list) {
    const n = mutant ? Math.min(r.count || count, count) : r.count || count;
    let { page, pageErrors, u } = await freshPage({ ...ctx, mutant });
    let bad = 0, err = null, made = 0;
    const seen = new Set();
    for (let i = 0; i < n && !err; i++) {
      if (i && i % 25 === 0) { await page.close(); ({ page, pageErrors, u } = await freshPage({ ...ctx, mutant, seed: ctx.seed + i })); }
      try {
        const reading = await r.make(u);
        made++;
        const probs = [].concat(r.check(reading) || []).filter(Boolean);
        for (const id of r.rules || [r.rule]) hits[id] = (hits[id] || 0) + 1;   // a check may cover several rules
        if (probs.length) { bad++; for (const p of probs) { const k = String(p).replace(/\d+/g, "#"); if (seen.has(k)) continue; seen.add(k); out.push({ part: "random", sev: "fail", rule: r.rule, message: `${r.id}: ${p}`, detail: reading && reading.label ? reading.label : JSON.stringify(reading).slice(0, 200), trail: [{ shot: await shot(page, ctx.outDir, `random-${r.id}-${i}`), label: `#${i + 1}` }] }); } }
      } catch (e) { err = e.message.split("\n")[0]; }
    }
    if (err) out.push({ part: "random", sev: "fail", rule: r.rule, message: `Couldn't make "${r.id}"`, detail: `after ${made}: ${err}` });
    for (const e of pageErrors) out.push({ part: "random", sev: "fail", message: "A page error", detail: `${r.id}: ${e}` });
    rows.push({ id: r.id, rule: r.rule, made, bad });
    await page.close();
  }
  return rows;
}

// ---- planted changes to the game's numbers ----
// Picks numbers in the data files (a match of `pattern`, its first group the number) and changes
// each one; the change is caught if the quick bot set or a case notices it.
function dataMutants(adapter, root, seed, max) {
  const r = rng(seed);
  const out = [];
  for (const d of (adapter.rulebook || {}).data || []) {
    const file = path.join(project.appRoot(root, adapter), d.file);
    const text = fs.readFileSync(file, "utf8");
    const re = new RegExp(d.pattern, "g");
    const lines = text.split("\n");
    const cands = [];
    let m;
    while ((m = re.exec(text))) {
      if (m[1] == null) continue;
      const lineNo = text.slice(0, m.index).split("\n").length - 1, line = lines[lineNo];
      if (lines.filter((l) => l === line).length !== 1) continue;            // the line must be unique to plant the change
      const at = m.index - text.slice(0, m.index).lastIndexOf("\n") - 1 + m[0].indexOf(m[1]);
      const n = Number(m[1]);
      const changed = line.slice(0, at) + String(n <= 1 ? n + 2 : n + 1) + line.slice(at + m[1].length);
      cands.push({ file: d.file, find: line, replace: changed, what: `${m[0].trim()} → ${String(n <= 1 ? n + 2 : n + 1)}`, line: lineNo + 1 });
    }
    r.shuffle(cands).slice(0, d.count || max).forEach((c, i) => out.push({ id: `${path.basename(d.file, ".js")}-L${c.line}`, ...c }));
  }
  return out;
}

async function dataChecks(ctx) {
  const { adapter, root, url, out, mutants } = ctx;
  const { playMutant } = require("./mutate");
  const list = dataMutants(adapter, root, ctx.seed, mutants);
  const rows = [];
  for (const m of list) {
    // First the rulebook's cases (quick); then the quick bot set.
    const mut = { file: m.file, find: m.find, replace: m.replace, applied: 0 };
    const sub = { ...ctx, out: [], hits: {} };
    const cr = await caseChecks(sub, { mutant: mut });
    let status, by;
    const failed = cr.find((c) => !c.ok);
    let rnd = null;
    if (!failed && mut.applied) { const rr = await randomChecks(sub, { mutant: mut }); rnd = rr.find((x) => x.bad) ? sub.out.find((f) => f.part === "random") : null; }
    if (!mut.applied) { status = "stale"; by = "the line is not served"; }
    else if (failed) { status = "caught"; by = `case ${failed.id}: ${failed.err || failed.problems[0]}`; }
    else if (rnd) { status = "caught"; by = `random check: ${rnd.message}`; }
    else if (ctx.deep) { const r = await playMutant({ adapter, m: { id: m.id, file: m.file, find: m.find, replace: m.replace }, url, outDir: path.join(ctx.outDir, "data"), root, parallel: 2 }); status = r.status; by = r.by; }
    else { status = "missed"; by = "no case or random check noticed (--deep also plays the quick bot set)"; }
    rows.push({ ...m, status, by });
    if (status === "missed") out.push({ part: "data", sev: "warn", message: `A changed number nothing notices: ${m.file} line ${m.line}`, detail: `${m.what} — no case or bot check caught it (a gap in the checks)` });
  }
  return rows;
}

async function main(argv = process.argv.slice(2), o = {}) {
  if (has(argv, "--help") || argv[0] === "help") { console.log(fs.readFileSync(__filename, "utf8").split("*/")[0].replace(/^\/\*\s*/, "")); return 0; }
  const root = project.findRoot(opt(argv, "--root") || o.root || process.cwd());
  const adapter = project.loadAdapter(root, opt(argv, "--game"));
  const R = adapter.rulebook;
  const say = has(argv, "--quiet") ? () => {} : (x) => console.log(x);
  if (!R) { console.error(`The ${adapter._game} adapter has no rulebook block yet (see README, "Rules checks").`); return 2; }
  const mode = R.mode || (adapter.quickModes || adapter.modes).find((m) => !(adapter.network && adapter.network(m))) || adapter.modes[0];
  const seed = parseInt(opt(argv, "--seed", "5000"), 10);
  const outDir = path.resolve(root, opt(argv, "--out") || path.join("bots", "reports", "rules"));
  fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
  const only = (opt(argv, "--only") || "dice,cases,random,data").split(",");
  const { server, url } = await serve(project.appRoot(root, adapter));
  const browser = await launch();
  const ctx = { browser, adapter, root, url, mode, seed, outDir, out: [], hits: {}, readings: {}, rolls: parseInt(opt(argv, "--rolls", "600"), 10), count: parseInt(opt(argv, "--count", "60"), 10), mutants: parseInt(opt(argv, "--mutants", "12"), 10), deep: has(argv, "--deep") };
  const Res = { at: new Date().toISOString(), game: adapter.name || adapter._game, mode, seed };
  try {
    if (only.includes("dice") && (R.dice || []).length) { say(`… dice (${R.dice.length} checks × ${ctx.rolls} rolls)`); Res.dice = await diceChecks(ctx); }
    if (only.includes("cases") && (R.cases || []).length) { say(`… ${R.cases.length} worked examples and edge cases`); Res.cases = await caseChecks(ctx); }
    if (only.includes("random") && (R.random || []).length) { say(`… random states`); Res.random = await randomChecks(ctx); }
    if (only.includes("data") && (R.data || []).length) { say(`… planted changes to the game's numbers`); Res.data = await dataChecks(ctx); }
  } finally { await browser.close(); server.close(); }
  const cover = coverage.summarize(adapter.rules, [{ mode: "rules", coverage: ctx.hits }]);
  Res.findings = ctx.out.map(({ trail, ...f }) => f);
  fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify({ ...Res, cover }, null, 1));
  const fails = ctx.out.filter((f) => f.sev === "fail"), warns = ctx.out.filter((f) => f.sev === "warn");
  const sec = (title, part, body) => `<section><h2>${title}</h2>${body}${ctx.out.filter((f) => f.part === part).map(P.card).join("") || "<p>✓ No problems.</p>"}</section>`;
  const html = P.frame(`Rules — ${Res.game}`, `<h1>Does ${P.esc(Res.game)} follow the book?</h1><p>${P.esc(Res.at)} · mode ${P.esc(mode)} · seed ${seed}</p><p><b>${fails.length}</b> fail · <b>${warns.length}</b> warn</p>
${Res.dice ? sec("Dice fairness", "dice", `<table><tr><th>check</th><th>rule</th><th>rolls</th><th>result</th></tr>${Res.dice.map((d) => `<tr class="${d.ok ? "" : "bad"}"><td>${P.esc(d.id)}</td><td>${P.esc(d.rule)}</td><td>${d.n}</td><td>${d.res.error ? P.esc(d.res.error) : d.res.table ? `χ² ${d.res.chi} (limit ${d.res.crit})` : `${d.res.seen} hits, expected ${d.res.want} (z ${d.res.z})`}</td></tr>`).join("")}</table>`) : ""}
${Res.cases ? sec("Rulebook examples and edge cases", "cases", `<table><tr><th>case</th><th>kind</th><th>rule</th><th>source</th><th></th></tr>${Res.cases.map((c) => `<tr class="${c.ok ? "" : "bad"}"><td>${P.esc(c.id)}</td><td>${P.esc(c.kind)}</td><td>${P.esc(c.rule)}</td><td>${P.esc(c.cite)}</td><td>${c.ok ? "✓" : "✗"}</td></tr>`).join("")}</table>`) : ""}
${Res.random ? sec("Random characters and states", "random", `<table><tr><th>check</th><th>rule</th><th>made</th><th>breaking a rule</th></tr>${Res.random.map((r) => `<tr class="${r.bad ? "bad" : ""}"><td>${P.esc(r.id)}</td><td>${P.esc(r.rule)}</td><td>${r.made}</td><td>${r.bad}</td></tr>`).join("")}</table>`) : ""}
${Res.data ? sec("Planted changes to the game's numbers", "data", `<p>${Res.data.filter((m) => m.status === "caught").length} of ${Res.data.length} caught.</p><table><tr><th>where</th><th>change</th><th>result</th></tr>${Res.data.map((m) => `<tr class="${m.status === "caught" ? "" : "meh"}"><td>${P.esc(m.file)}:${m.line}</td><td><code>${P.esc(m.what)}</code></td><td><b>${m.status}</b> — ${P.esc(m.by)}</td></tr>`).join("")}</table>`) : ""}
<section><h2>Rules table</h2><p>${P.esc(coverage.terminal(cover)).replace(/\n/g, "<br>")}</p></section>`);
  fs.writeFileSync(path.join(outDir, "index.html"), html);
  say(`\n${fails.length} fail · ${warns.length} warn\n` + ctx.out.slice(0, 14).map((f) => `  ${f.sev === "fail" ? "✗" : "!"} [${f.part}] ${f.message}${f.detail ? " — " + String(f.detail).slice(0, 160) : ""}`).join("\n") + `\n${coverage.terminal(cover)}\nReport: ${path.relative(process.cwd(), path.join(outDir, "index.html"))}`);
  return fails.length ? 1 : 0;
}

module.exports = { main, fit, rate, chiCrit, dataMutants };
