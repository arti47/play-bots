/* lib/health.js — play-bots health: does the app keep working over time and across versions?
   Game-neutral; it plays through the adapter's own session script.
     saves    every saved game in bots/saves/ (one per past version) still opens with no page error,
              shows a screen with controls, keeps its data, and passes the adapter's own check
     update   a new version arrives mid-game (a reload in the middle of a session and between
              sessions): no saved data lost, and the game plays on
     soak     many sessions in a row: memory, page size, saved-data size and time per session must
              not keep growing; the session script must keep playing
     speed    first load on a slow phone connection (time, first paint, bytes, requests) against
              budgets, and — if the app has a service worker — that it opens offline after one visit

     play-bots health [--only saves,update,soak,speed] [--sessions N] [--mode m] [--seed N]
     play-bots health save [name] [--app <dir>]   play one session and keep its saved data as
                                                  bots/saves/<name>.json (commit it; --app serves an
                                                  older checkout of the app to make an old save)
       --game g  --root dir  --out dir  --quiet

   Adapter (all optional): health: { mode, sessions, saves: "bots/saves", check: pageFnSource →
   [problems], updateAtStep, budgets: { loadMs, bytes, requests, storageBytes } }.
   History (committed): bots/history/health.json. Exit: 0 clean · 1 a fail · 2 bad input. */
const fs = require("fs");
const path = require("path");
const { serve, launch } = require("../core/env");
const { runMode, preparePage } = require("../core/runner");
const OBSERVE = require("../core/ux/observe");
const project = require("./project");
const P = require("./page");

function opt(argv, name, def) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def; }
const has = (argv, f) => argv.includes(f);
const dump = (page) => page.evaluate(() => { const o = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } } catch (_) {} return o; }).catch(() => ({}));
const bytes = (o) => Object.entries(o).reduce((n, [k, v]) => n + k.length + String(v || "").length, 0);
const loadScript = (storage) => `(() => { try { if (sessionStorage.getItem("pb.saveLoaded")) return; sessionStorage.setItem("pb.saveLoaded", "1"); localStorage.clear(); const d = ${JSON.stringify(storage)}; for (const k in d) localStorage.setItem(k, d[k]); } catch (_) {} })();`;
const LONGTASKS = `(() => { window.__pbLong = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.duration > 200) window.__pbLong++; }).observe({ type: "longtask", buffered: true }); } catch (_) {} })();`;
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const third = (a, k) => { const n = Math.max(1, Math.floor(a.length / 3)); return k === 0 ? a.slice(0, n) : a.slice(-n); };
const MB = (b) => (b / 1048576).toFixed(1) + " MB";

// Saved data lost between two dumps: keys gone, or a big value cut to under half.
function lost(before, after) {
  const out = [];
  for (const [k, v] of Object.entries(before)) {
    if (/^(pb\.|bots\.)/.test(k)) continue;
    if (!(k in after)) out.push(`"${k}" is gone (${String(v).length} chars)`);
    else if (String(v).length > 200 && String(after[k]).length < String(v).length / 2) out.push(`"${k}" shrank from ${String(v).length} to ${String(after[k]).length} chars`);
  }
  return out;
}

// One run of the adapter's session script, its pictures in outDir/<part>/ (trail paths made relative to outDir).
async function playOne({ browser, adapter, mode, seed, url, root, outDir, opts, part = "run" }) {
  const r = await runMode({ adapter, mode, seed, opts: { quick: true, ...adapter.quick, ...opts }, baseUrl: url, browser, outDir: path.join(outDir, part), root });
  for (const f of r.findings) { if (f.trail) f.trail = f.trail.map((x) => ({ ...x, shot: part + "/" + x.shot })); else if (f.shot) f.trail = [{ shot: part + "/" + f.shot, label: f.message }]; }
  return r;
}

// ---- saves ----
async function saves({ browser, url, adapter, root, outDir, mode, seed }) {
  const H = adapter.health || {};
  const dir = path.resolve(root, H.saves || path.join("bots", "saves"));
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : [];
  const rows = [], findings = [];
  if (!files.length) findings.push({ sev: "note", message: "No saved games to check yet", detail: `Make one per release: npx play-bots health save <version> (into ${path.relative(root, dir)})` });
  for (const f of files) {
    const save = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    const { page, pageErrors } = await preparePage(browser, adapter, mode, seed, loadScript(save.storage || {}));
    await page.addInitScript(OBSERVE);
    let ok = true; const notes = [];
    try {
      await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "load" });
      await page.evaluate(() => window.__ux.settle(250, 5000)).catch(() => {}); await page.waitForTimeout(400);
      const s = await page.evaluate(() => window.__ux.snapshot({})).catch(() => null);
      if (!s || !s.controls.length) { ok = false; notes.push("the app opened to an empty screen"); }
      if (H.check) { const probs = await page.evaluate(`(${H.check})()`).catch((e) => ["the adapter's check threw: " + e.message]); if (probs && probs.length) { ok = false; notes.push(...probs); } }
      // Open it again: the app may rewrite (migrate) the data; nothing may be lost on the way.
      const mid = await dump(page);
      await page.reload({ waitUntil: "load" }); await page.waitForTimeout(400);
      const after = await dump(page);
      const gone = lost(save.storage || {}, after).concat(lost(mid, after));
      if (gone.length) { ok = false; notes.push("saved data lost: " + gone.slice(0, 4).join("; ")); }
      const shot = path.join(outDir, "shots", `save-${f.replace(/\.json$/, "")}.png`); fs.mkdirSync(path.dirname(shot), { recursive: true });
      await page.screenshot({ path: shot }).catch(() => {});
      if (pageErrors.length) { ok = false; notes.push(...pageErrors.slice(0, 3).map((e) => "page error: " + e)); }
      rows.push({ file: f, version: save.version || "", at: save.at || "", ok, notes, shot: path.relative(outDir, shot) });
      if (!ok) findings.push({ sev: "fail", message: `A saved game from ${save.version || f} doesn't open cleanly`, where: f, detail: notes.join(" · "), trail: [{ shot: path.relative(outDir, shot), label: f }] });
    } finally { await page.close(); }
  }
  return { rows, findings };
}

async function makeSave({ browser, url, adapter, root, outDir, mode, seed, name }) {
  let storage = {};
  const r = await playOne({ browser, adapter, mode, seed, url, root, outDir, part: "save", opts: { sessions: 1, beforeClose: async (ctx) => { storage = await dump(ctx.page); } } });
  const dir = path.resolve(root, (adapter.health || {}).saves || path.join("bots", "saves"));
  fs.mkdirSync(dir, { recursive: true });
  let version = name;
  try { version = name || JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version; } catch (_) {}
  const file = path.join(dir, `${String(version).replace(/[^\w.-]+/g, "_")}.json`);
  fs.writeFileSync(file, JSON.stringify({ version, at: new Date().toISOString().slice(0, 10), mode, seed, storage }, null, 1) + "\n");
  return { file, keys: Object.keys(storage).length, size: bytes(storage), pass: r.pass, fails: r.findings.filter((f) => f.type !== "note").map((f) => f.message) };
}

// ---- a new version arriving mid-game ----
async function update({ browser, url, override, adapter, root, outDir, mode, seed }) {
  const H = adapter.health || {}, up = (adapter.ux || {}).update || H.update || {};
  const events = [];
  const reload = async (v, why) => {
    const before = await dump(v.page);
    if (up.sw && override) override(up.sw, (b) => b + "\n// play-bots: new version " + Date.now());
    await v.page.reload({ waitUntil: "load" }); await v.page.waitForTimeout(500);
    const after = await dump(v.page);
    const gone = lost(before, after);
    events.push({ why, ok: !gone.length, gone });
    if (gone.length) await v.find("invariant", "Saved data lost when a new version loaded", gone.slice(0, 4).join("; ") + ` (${why})`);
  };
  const r = await playOne({ browser, adapter, mode, seed, url, root, outDir, part: "update", opts: { sessions: 2, trace: true, reloadAt: H.updateAtStep || 12, onReload: (v, label) => reload(v, `mid-session, after "${label}"`), afterSession: async (ctx, s) => { if (s === 0) await reload(ctx, "between sessions"); } } });
  if (up.sw && override) override(up.sw, null);
  const findings = r.findings.filter((f) => f.type !== "note").map((f) => ({ sev: "fail", message: f.type === "stall" ? `After the new version loaded, play couldn't carry on: ${f.message}` : f.message, detail: f.detail, trail: f.trail, where: f.type }));
  return { events, findings, steps: r.steps };
}

// ---- many sessions in a row ----
async function soak({ browser, url, adapter, root, outDir, mode, seed, sessions }) {
  const samples = [];
  let t = Date.now();
  const sample = async (ctx, s) => {
    const page = ctx.page;
    let heap = 0, nodes = 0;
    try { const cdp = await page.context().newCDPSession(page); await cdp.send("HeapProfiler.collectGarbage").catch(() => {}); await cdp.send("Performance.enable"); const m = (await cdp.send("Performance.getMetrics")).metrics; heap = (m.find((x) => x.name === "JSHeapUsedSize") || {}).value || 0; nodes = (m.find((x) => x.name === "Nodes") || {}).value || 0; await cdp.detach(); } catch (_) {}
    const storage = bytes(await dump(page));
    const long = await page.evaluate(() => window.__pbLong || 0).catch(() => 0);
    samples.push({ session: s + 1, ms: Date.now() - t, heap, nodes, storage, long });
    t = Date.now();
  };
  const r = await playOne({ browser, adapter, mode, seed, url, root, outDir, part: "soak", opts: { sessions, trace: true, extraInit: LONGTASKS, afterSession: sample } });
  const findings = r.findings.filter((f) => f.type !== "note").map((f) => ({ sev: "fail", message: f.message, detail: f.detail, trail: f.trail, where: `session ${f.step ? "step " + f.step : ""}` }));
  if (samples.length >= 6) {
    const k = (key) => [avg(third(samples.map((x) => x[key]), 0)), avg(third(samples.map((x) => x[key]), 2))];
    const [h0, h1] = k("heap"), [n0, n1] = k("nodes"), [m0, m1] = k("ms");
    if (h1 - h0 > 15 * 1048576 && h1 > h0 * 1.5) findings.push({ sev: "warn", message: "Memory keeps growing from session to session", detail: `${MB(h0)} early → ${MB(h1)} late` });
    if (n1 - n0 > 2000 && n1 > n0 * 2) findings.push({ sev: "warn", message: "The page keeps growing (more and more elements)", detail: `${Math.round(n0)} → ${Math.round(n1)} elements — a list that is never trimmed?` });
    if (m1 - m0 > 3000 && m1 > m0 * 1.8) findings.push({ sev: "warn", message: "Sessions get slower the longer you play", detail: `${(m0 / 1000).toFixed(1)} s → ${(m1 / 1000).toFixed(1)} s per session` });
  }
  const last = samples[samples.length - 1];
  const limit = ((adapter.health || {}).budgets || {}).storageBytes || 4 * 1048576;
  if (last && last.storage > limit) findings.push({ sev: "warn", message: "Saved data is close to the browser's limit (about 5 MB)", detail: `${MB(last.storage)} after ${samples.length} sessions` });
  else if (last && samples.length > 1) { const per = (last.storage - samples[0].storage) / Math.max(1, samples.length - 1); if (per > 0) { const left = Math.floor((5 * 1048576 - last.storage) / per); if (left < 200) findings.push({ sev: "warn", message: "Saved data will fill the browser's storage", detail: `+${Math.round(per / 1024)} KB per session → full in about ${left} more sessions` }); } }
  return { samples, findings };
}

// ---- speed and offline ----
async function speed({ browser, url, adapter, outDir }) {
  const B = Object.assign({ loadMs: 6000, bytes: 6 * 1048576, requests: 150 }, (adapter.health || {}).budgets || {});
  const vp = adapter.viewport || { width: 390, height: 844 };
  const context = await browser.newContext({ viewport: vp, serviceWorkers: "block" });
  const page = await context.newPage();
  if (adapter.blockRoutes) for (const pat of adapter.blockRoutes) await page.route(pat, (rt) => rt.abort());
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 200 * 1024, uploadThroughput: 90 * 1024 });
  let total = 0, requests = 0; cdp.on("Network.loadingFinished", (e) => { total += e.encodedDataLength || 0; requests++; });
  const t0 = Date.now();
  await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "load", timeout: 60000 });
  const loadMs = Date.now() - t0;
  const fcp = Math.round(await page.evaluate(() => (performance.getEntriesByName("first-contentful-paint")[0] || {}).startTime || 0));
  await context.close();
  const m = { loadMs, fcp, bytes: total, requests };
  const findings = [];
  if (loadMs > B.loadMs) findings.push({ sev: "warn", message: "Slow first load on a phone connection", detail: `${(loadMs / 1000).toFixed(1)} s (budget ${(B.loadMs / 1000).toFixed(1)} s) — first paint ${(fcp / 1000).toFixed(1)} s` });
  if (total > B.bytes) findings.push({ sev: "warn", message: "The app is big to download", detail: `${MB(total)} (budget ${MB(B.bytes)})` });
  if (requests > B.requests) findings.push({ sev: "warn", message: "Many files to download", detail: `${requests} requests (budget ${B.requests})` });
  // Offline after one visit (only if the app installs a service worker — an installable app should).
  const oc = await browser.newContext({ viewport: vp, serviceWorkers: "allow", reducedMotion: "reduce" });
  const op = await oc.newPage();
  if (adapter.blockRoutes) for (const pat of adapter.blockRoutes) await op.route(pat, (rt) => rt.abort());
  await op.addInitScript(OBSERVE);
  await op.goto(url + (adapter.entry || "/index.html"), { waitUntil: "load" });
  const sw = await op.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 10000 }).then(() => true).catch(() => false);
  let offline = null;
  if (!sw) findings.push({ sev: "note", message: "No service worker took control: the app won't open without a connection", detail: "Fine for a web page; an installable app should work offline" });
  else {
    await op.waitForTimeout(1500);
    await oc.setOffline(true);
    let err = "";
    await op.reload({ waitUntil: "load", timeout: 15000 }).catch((e) => { err = e.message.split("\n")[0]; });
    await op.evaluate(() => window.__ux && window.__ux.settle(300, 6000)).catch(() => {});
    await op.waitForTimeout(600);   // a fade-in
    const s = await op.evaluate(() => window.__ux && window.__ux.snapshot({})).catch(() => null);
    offline = !err && !!(s && s.controls.length);
    const shot = path.join(outDir, "shots", "offline.png"); fs.mkdirSync(path.dirname(shot), { recursive: true }); await op.screenshot({ path: shot }).catch(() => {});
    if (!offline) findings.push({ sev: "fail", message: "The app doesn't open offline after a first visit", detail: err || "the page came up empty", trail: [{ shot: path.relative(outDir, shot), label: "offline reload" }] });
  }
  await oc.close();
  return { m, budgets: B, offline, sw, findings };
}

async function main(argv = process.argv.slice(2), o = {}) {
  if (has(argv, "--help") || argv[0] === "help") { console.log(fs.readFileSync(__filename, "utf8").split("*/")[0].replace(/^\/\*\s*/, "")); return 0; }
  const sub = argv[0] && !argv[0].startsWith("--") ? argv[0] : null;
  const root = project.findRoot(opt(argv, "--root") || o.root || process.cwd());
  const adapter = project.loadAdapter(root, opt(argv, "--game"));
  const H = adapter.health || {};
  const say = has(argv, "--quiet") ? () => {} : (x) => console.log(x);
  const mode = opt(argv, "--mode") || H.mode || (adapter.quickModes || adapter.modes).find((m) => !(adapter.network && adapter.network(m))) || adapter.modes[0];
  const seed = parseInt(opt(argv, "--seed", "3000"), 10);
  const appDir = opt(argv, "--app") ? path.resolve(opt(argv, "--app")) : project.appRoot(root, adapter);
  const outDir = path.resolve(root, opt(argv, "--out") || path.join("bots", "reports", "health"));
  if (sub !== "save") { fs.rmSync(outDir, { recursive: true, force: true }); }
  fs.mkdirSync(outDir, { recursive: true });
  const { server, url, override } = await serve(appDir);
  const browser = await launch();
  try {
    if (sub === "save") {
      const r = await makeSave({ browser, url, adapter, root, outDir, mode, seed, name: argv[1] && !argv[1].startsWith("--") ? argv[1] : null });
      say(`Saved ${path.relative(process.cwd(), r.file)}: ${r.keys} keys, ${Math.round(r.size / 1024)} KB${r.pass ? "" : " — the session had problems: " + r.fails.slice(0, 3).join("; ")}`);
      return 0;
    }
    const only = (opt(argv, "--only") || "saves,update,soak,speed").split(",");
    const R = { at: new Date().toISOString(), game: adapter.name || adapter._game, mode, seed };
    if (only.includes("saves")) { say("… saves"); R.saves = await saves({ browser, url, adapter, root, outDir, mode, seed }); }
    if (only.includes("update")) { say("… a new version mid-game"); R.update = await update({ browser, url, override, adapter, root, outDir, mode, seed }); }
    if (only.includes("soak")) { const n = parseInt(opt(argv, "--sessions", String(H.sessions || 20)), 10); say(`… ${n} sessions in a row`); R.soak = await soak({ browser, url, adapter, root, outDir, mode, seed, sessions: n }); }
    if (only.includes("speed")) { say("… speed and offline"); R.speed = await speed({ browser, url, adapter, outDir }); }
    const all = ["saves", "update", "soak", "speed"].flatMap((k) => (R[k] ? R[k].findings.map((f) => ({ ...f, part: k })) : []));
    const fails = all.filter((f) => f.sev === "fail");
    // History (committed): speed and soak numbers over time.
    const hf = path.join(project.botsDir(root), "history", "health.json");
    let hist = []; try { hist = JSON.parse(fs.readFileSync(hf, "utf8")); } catch (_) {}
    if (R.speed || R.soak) { hist.push({ at: R.at.slice(0, 10), ...(R.speed ? { loadMs: R.speed.m.loadMs, fcp: R.speed.m.fcp, bytes: R.speed.m.bytes, requests: R.speed.m.requests } : {}), ...(R.soak && R.soak.samples.length ? { sessions: R.soak.samples.length, msPerSession: Math.round(avg(R.soak.samples.map((x) => x.ms))), heapMB: +(R.soak.samples[R.soak.samples.length - 1].heap / 1048576).toFixed(1), storageKB: Math.round(R.soak.samples[R.soak.samples.length - 1].storage / 1024) } : {}), fails: fails.length }); fs.mkdirSync(path.dirname(hf), { recursive: true }); fs.writeFileSync(hf, JSON.stringify(hist.slice(-100), null, 1) + "\n"); }
    if ((R.speed || R.soak) && hist.length > 1) { const w = require("./trends").worse(hist[hist.length - 2], hist[hist.length - 1]); if (w.length) say(require("./trends").say(w)); }
    fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify(R, (k, v) => (k === "trail" ? undefined : v), 1));
    const sec = (title, part, body) => `<section><h2>${title}</h2>${body}${all.filter((f) => f.part === part).map(P.card).join("") || "<p>✓ No problems.</p>"}</section>`;
    const histRows = hist.slice(-12).map((h) => `<tr><td>${P.esc(h.at)}</td><td>${h.loadMs != null ? (h.loadMs / 1000).toFixed(1) + " s" : ""}</td><td>${h.bytes != null ? MB(h.bytes) : ""}</td><td>${h.msPerSession != null ? (h.msPerSession / 1000).toFixed(1) + " s" : ""}</td><td>${h.heapMB ?? ""}</td><td>${h.storageKB != null ? h.storageKB + " KB" : ""}</td><td>${h.fails}</td></tr>`).join("");
    const html = P.frame(`Health — ${R.game}`, `<h1>Does ${P.esc(R.game)} keep working?</h1><p>${P.esc(R.at)} · mode ${P.esc(mode)} · seed ${seed}</p><p><b>${fails.length}</b> fail · <b>${all.filter((f) => f.sev === "warn").length}</b> warn</p>
${R.saves ? sec("Old saved games", "saves", `<table><tr><th>save</th><th>version</th><th>made</th><th></th><th></th></tr>${R.saves.rows.map((x) => `<tr class="${x.ok ? "" : "bad"}"><td>${P.esc(x.file)}</td><td>${P.esc(x.version)}</td><td>${P.esc(x.at)}</td><td>${x.ok ? "✓ opens" : "✗ " + P.esc(x.notes.join(" · "))}</td><td><a href="${P.esc(x.shot)}">picture</a></td></tr>`).join("")}</table>`) : ""}
${R.update ? sec("A new version mid-game", "update", `<ul>${R.update.events.map((e) => `<li>${e.ok ? "✓" : "✗"} reload ${P.esc(e.why)}${e.gone.length ? " — " + P.esc(e.gone.join("; ")) : ": no saved data lost"}</li>`).join("")}</ul>`) : ""}
${R.soak ? sec("Many sessions in a row", "soak", `<table><tr><th>session</th><th>time</th><th>memory</th><th>elements</th><th>saved data</th><th>long tasks</th></tr>${R.soak.samples.map((x) => `<tr><td>${x.session}</td><td>${(x.ms / 1000).toFixed(1)} s</td><td>${MB(x.heap)}</td><td>${x.nodes}</td><td>${Math.round(x.storage / 1024)} KB</td><td>${x.long}</td></tr>`).join("")}</table>`) : ""}
${R.speed ? sec("Speed and offline", "speed", `<p>First load on a slow phone connection: <b>${(R.speed.m.loadMs / 1000).toFixed(1)} s</b> (first paint ${(R.speed.m.fcp / 1000).toFixed(1)} s) · ${MB(R.speed.m.bytes)} in ${R.speed.m.requests} files · offline after a visit: ${R.speed.sw ? (R.speed.offline ? "✓ works" : "✗ broken") : "no service worker"}</p>`) : ""}
<section><h2>History</h2><table><tr><th>date</th><th>load</th><th>size</th><th>per session</th><th>memory MB</th><th>saved data</th><th>fails</th></tr>${histRows}</table></section>`);
    fs.writeFileSync(path.join(outDir, "index.html"), html);
    say(`\n${fails.length} fail · ${all.filter((f) => f.sev === "warn").length} warn\n` + all.filter((f) => f.sev !== "note").slice(0, 12).map((f) => `  ${f.sev === "fail" ? "✗" : "!"} [${f.part}] ${f.message}${f.detail ? " — " + String(f.detail).slice(0, 140) : ""}`).join("\n") + `\nReport: ${path.relative(process.cwd(), path.join(outDir, "index.html"))}`);
    return fails.length ? 1 : 0;
  } finally { await browser.close(); server.close(); }
}

module.exports = { main, lost };
