/* lib/ui.js — play-bots ui: does every screen still look right? Game-neutral; the adapter's `ui`
   block lists the screens and how to open each one (through the screen, as a person would).
     pictures     every screen in light and dark, on a phone and a desktop, compared with the
                  approved picture (bots/approved/ui/, committed). A new or changed look fails until
                  approved: the report shows approved | now | the difference side by side, then
                  `play-bots ui --approve` (all) or `--approve <screen>` (one) takes the new look.
     screens      the same screens on odd screens — a small phone, a phone on its side, a tablet,
                  the largest text — and at the normal sizes: sideways scroll, a control partly off
                  the screen, something sticking out of its panel, text cut off, controls on top of
                  each other, fixed bars covering most of the screen
     text         every word made 40% longer (as a translation would): what breaks that didn't before
     consistency  across all screens: how many fonts and text sizes, the same button looking
                  different on different screens, close buttons of different sizes, the main button
                  changing its look, colours that are nearly (but not quite) the same

     play-bots ui [--only pictures,screens,text,consistency] [--screens a,b] [--approve [screen]]
       --seed N  (default 4242: pictures need the same seed every time)   --parallel N (3)
       --game g  --root dir  --out dir  --quiet

   The adapter's `ui` block:
     screens: [{ name, open(u), mask?: [css], storage?: false (start with no set-up data), init?: page-script
               source run before the app's own start-up script, wait?: ms }]
     setup(u)       run once; the app's stored data afterwards is loaded before every screen
     mode           which one-device mode to open (default: the first non-network quick mode)
     themes         { name: { colorScheme, init?: page-script source } }   default light + dark
     sizes          { name: { width, height } }       default phone 390×844, desktop 1280×800
     odd            { name: { width, height, fontScale? } }   default small, landscape, tablet, large text
     mask: [css]    things that change every time (clocks, random art) painted over in every picture
     threshold      share of pixels that may differ (default 0.001); tolerance per colour (default 40)
     fullPage       pictures of the whole scrolling page (default: what fits on the screen)
     format         "png" (default, exact) or "jpeg" (about a fifth of the size, for apps with textured
                    backgrounds; same pixels give the same file, so comparing still works) · quality (85)
     maxFonts (3), maxSizes (10), lengthen (0.4), approved ("bots/approved/ui"), accept: [{ kind, screen?, why }]
   `u` is the same as for rules checks (tap, type, choose, check, read, go, eval, wait, closeDialogs).
   Pictures depend on the machine's fonts: approve and compare on the same kind of machine.
   Exit: 0 clean · 1 a picture not approved, a page error, sideways scroll or a screen that won't open · 2 bad input. */
const fs = require("fs");
const path = require("path");
const { serve, launch } = require("../core/env");
const { preparePage } = require("../core/runner");
const OBSERVE = require("../core/ux/observe");
const LAYOUT = require("../core/ux/layout");
const project = require("./project");
const { makeU } = require("./verbs");
const P = require("./page");

function opt(argv, name, def) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def; }
const has = (argv, f) => argv.includes(f);
const EXT = (U) => (U.format === "jpeg" ? ".jpg" : ".png");
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const THEMES = { light: { colorScheme: "light" }, dark: { colorScheme: "dark" } };
const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };
const ODD = { small: { width: 320, height: 568 }, landscape: { width: 844, height: 390 }, tablet: { width: 820, height: 1180 }, "large text": { width: 390, height: 844, fontScale: 2 } };
const KIND = {
  "picture-new": ["fail", "A screen with no approved picture yet"],
  "picture-changed": ["fail", "A screen looks different from its approved picture"],
  "picture-stale": ["note", "An approved picture of a screen the adapter no longer lists"],
  "open-failed": ["fail", "A screen couldn't be opened"],
  error: ["fail", "A page error"],
  overflow: ["fail", "The screen scrolls sideways"],
  offscreen: ["warn", "Part of something is off the edge of the screen"],
  poke: ["warn", "Something sticks out of its panel"],
  cut: ["warn", "Text cut off (no … to say so)"],
  overlap: ["warn", "Two controls on top of each other"],
  bars: ["warn", "Fixed bars cover most of the screen"],
  short: ["note", "A label shortened with … (with longer text)"],
  fonts: ["warn", "Many fonts"],
  sizes: ["warn", "Many text sizes"],
  "look-varies": ["note", "The same button looks different on different screens"],
  "close-varies": ["note", "Close buttons come in different sizes"],
  "main-varies": ["warn", "The main button changes its look from screen to screen"],
  "near-colours": ["note", "Colours that are nearly the same (one may be a slip)"],
};
// Clock frozen at a fixed date (moving on with real time, so timers still work); random numbers seeded.
const FREEZE = `(() => { const base = Date.UTC(2026, 0, 1, 12, 0, 0), t0 = performance.now(), R = Date; const now = () => base + Math.floor(performance.now() - t0);
  class D extends R { constructor(...a) { if (a.length) super(...a); else super(now()); } static now() { return now(); } } window.Date = D; })();`;
const loadStorage = (st) => `(() => { try { if (sessionStorage.getItem("pb.uiLoaded")) return; sessionStorage.setItem("pb.uiLoaded", "1"); const d = ${JSON.stringify(st || {})}; for (const k in d) localStorage.setItem(k, d[k]); } catch (_) {} })();`;
const dump = (page) => page.evaluate(() => { const o = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } } catch (_) {} return o; }).catch(() => ({}));
const ready = async (page, ms = 250) => { await page.evaluate(() => window.__ux && window.__ux.settle(150, 3000)).catch(() => {}); await page.evaluate(() => document.fonts && document.fonts.ready.then(() => 1)).catch(() => {}); await page.waitForTimeout(ms); };
const pickMode = (adapter, U) => U.mode || (adapter.quickModes || adapter.modes || []).find((m) => !(adapter.network && adapter.network(m))) || adapter.modes[0];

// Compare two pictures in the browser (no image library needed): how many pixels differ, where, and a picture of it.
async function compare(page, a, b, tol) {
  const url = (f) => `data:image/${/\.jpe?g$/.test(f) ? "jpeg" : "png"};base64,` + fs.readFileSync(f).toString("base64");
  return page.evaluate(async ([A0, B0, tol]) => {
    const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const [A, B] = await Promise.all([load(A0), load(B0)]);
    if (A.width !== B.width || A.height !== B.height) return { size: `${A.width}×${A.height} → ${B.width}×${B.height}` };
    const w = A.width, h = A.height, c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(A, 0, 0); const da = x.getImageData(0, 0, w, h).data; x.clearRect(0, 0, w, h); x.drawImage(B, 0, 0); const db = x.getImageData(0, 0, w, h).data;
    const out = x.createImageData(w, h), o = out.data; let n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let i = 0; i < da.length; i += 4) {
      const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
      if (d > tol) { n++; o[i] = 230; o[i + 1] = 20; o[i + 2] = 60; o[i + 3] = 255; const p = i / 4, px = p % w, py = (p - px) / w; if (px < x0) x0 = px; if (py < y0) y0 = py; if (px > x1) x1 = px; if (py > y1) y1 = py; }
      else { const g = (db[i] + db[i + 1] + db[i + 2]) / 3; o[i] = o[i + 1] = o[i + 2] = 200 + g * 0.2; o[i + 3] = 255; }
    }
    x.putImageData(out, 0, 0);
    return { n, total: w * h, box: n ? [x0, y0, x1, y1] : null, png: n ? c.toDataURL("image/png") : null };
  }, [url(a), url(b), tol]);
}

// One screen in one theme: open it, a picture per size; in the first theme also the layout, odd screens, longer text and looks.
async function oneScreen(ctx, sc, themeName, first) {
  const { browser, adapter, U, url, mode, seed, store, outDir, sizes, odd, only } = ctx;
  const th = (U.themes || THEMES)[themeName];
  const sizeNames = Object.keys(sizes);
  const res = { screen: sc.name, theme: themeName, pictures: [], findings: [], looks: null };
  const add = (kind, size, detail, shot) => res.findings.push({ kind, sev: KIND[kind][0], message: KIND[kind][1], screen: sc.name, where: `${sc.name} · ${themeName}${size ? " · " + size : ""}`, size, detail, trail: shot ? [{ shot, label: `${sc.name} · ${size || ""}` }] : [] });
  const init = FREEZE + loadStorage(sc.storage === false ? {} : store) + (th.init || "") + (sc.init || "");
  const { page, pageErrors } = await preparePage(browser, adapter, mode, seed, init, { pageOpts: { viewport: sizes[sizeNames[0]], colorScheme: th.colorScheme || "light" } });
  await page.addInitScript(OBSERVE); await page.addInitScript(LAYOUT);
  const cfg = adapter.ux || {};
  // "short" (a label ending in …) is by design at normal text length; it is only news with longer text.
  const lay = (keepShort) => page.evaluate((c) => window.__layout.problems(c), { dialog: cfg.dialog, nav: cfg.nav }).then((a) => (keepShort ? a : a.filter((p) => p.kind !== "short"))).catch(() => []);
  // A picture of problems: each outlined in red, the first scrolled into view (then put back as it was).
  const shootProblems = async (name, probs) => { const y = await page.evaluate(() => scrollY).catch(() => 0); await page.evaluate((ids) => window.__layout.show(ids), probs.map((p) => p.id).filter(Boolean)).catch(() => {}); const s = await shoot(name); await page.evaluate((y) => { window.__layout.unshow(); scrollTo(0, y); }, y).catch(() => {}); return s; };
  const shoot = async (name) => { const f = path.join(outDir, "now", name + EXT(U)); fs.mkdirSync(path.dirname(f), { recursive: true }); await page.screenshot({ path: f, ...(EXT(U) === ".jpg" ? { type: "jpeg", quality: U.quality || 85 } : {}), animations: "disabled", caret: "hide", fullPage: !!U.fullPage, mask: (U.mask || []).concat(sc.mask || []).map((c) => page.locator(c)), maskColor: "#ff00ff" }).catch(() => {}); return path.relative(outDir, f); };
  try {
    await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "load" });
    await ready(page, 300);
    try { await sc.open(makeU(page, adapter)); }
    catch (e) { const s = await shoot(`${slug(sc.name)}.${themeName}.failed`); add("open-failed", sizeNames[0], e.message, s); return res; }
    await ready(page, sc.wait || 300);
    for (const sz of sizeNames) {
      await page.setViewportSize(sizes[sz]); await ready(page);
      const file = `${slug(sc.name)}.${themeName}.${slug(sz)}`;
      if (only.has("pictures")) res.pictures.push({ screen: sc.name, theme: themeName, size: sz, file: file + EXT(U), shot: await shoot(file) });
      if (first && only.has("screens")) { const probs = await lay(); if (probs.length) { const s = await shootProblems(`${file}.layout`, probs); for (const p of probs) add(p.kind, sz, `${p.what}: ${p.detail}`, s); } }
    }
    if (first) {
      await page.setViewportSize(sizes[sizeNames[0]]); await ready(page);
      if (only.has("consistency")) res.looks = await page.evaluate((c) => { const L = window.__layout.looks(c); const s = window.__ux.snapshot(c); L.primary = s.primary; return L; }, { dialog: cfg.dialog, nav: cfg.nav }).catch(() => null);
      if (only.has("screens")) for (const [nm, v] of Object.entries(odd)) {
        await page.setViewportSize({ width: v.width, height: v.height });
        if (v.fontScale) await page.evaluate((k) => { const st = document.createElement("style"); st.id = "pb-font"; st.textContent = `html{font-size:${k * 100}% !important}`; document.head.appendChild(st); }, v.fontScale);
        await ready(page);
        const probs = await lay();
        if (probs.length) { const s = await shootProblems(`${slug(sc.name)}.odd.${slug(nm)}`, probs); for (const p of probs) add(p.kind, nm, `${p.what}: ${p.detail}`, s); }
        if (v.fontScale) await page.evaluate(() => { const e = document.getElementById("pb-font"); if (e) e.remove(); });
      }
      if (only.has("text")) {
        await page.setViewportSize(sizes[sizeNames[0]]); await ready(page);
        const tag = () => page.evaluate((c) => window.__layout.problems(c).map((p) => p.kind + "|" + p.id), { dialog: cfg.dialog, nav: cfg.nav }).catch(() => []);
        const before = new Set(await tag());
        await page.evaluate((k) => window.__layout.lengthen(k), U.lengthen || 0.4);
        await ready(page);
        const after = await lay(true);
        const fresh = after.filter((p) => !before.has(p.kind + "|" + p.id));
        if (fresh.length) { const s = await shootProblems(`${slug(sc.name)}.longer-text`, fresh); for (const p of fresh) { add(p.kind, "longer text", `${p.what}: ${p.detail}`, s); res.findings[res.findings.length - 1].sev = p.kind === "overflow" ? "warn" : res.findings[res.findings.length - 1].sev; res.findings[res.findings.length - 1].longer = true; } }
      }
    }
  } finally {
    for (const e of pageErrors) add("error", null, e);
    await page.close().catch(() => {});
  }
  return res;
}

// Consistency across screens, from each screen's looks (first theme, first size).
function consistency(all, U) {
  const out = [], add = (kind, where, detail) => out.push({ kind, sev: KIND[kind][0], message: KIND[kind][1], where, detail });
  const fonts = {}, sizes = {}, colors = {};
  for (const { screen, looks } of all) {
    for (const [f, n] of Object.entries(looks.fonts)) (fonts[f] = fonts[f] || { n: 0, on: new Set() }).n += n, fonts[f].on.add(screen);
    for (const [z, n] of Object.entries(looks.sizes)) (sizes[z] = sizes[z] || { n: 0, on: new Set() }).n += n, sizes[z].on.add(screen);
    for (const [c, n] of Object.entries(looks.colors)) (colors[c] = colors[c] || { n: 0, on: new Set() }).n += n, colors[c].on.add(screen);
  }
  const fl = Object.entries(fonts).sort((a, b) => b[1].n - a[1].n);
  if (fl.length > (U.maxFonts || 3)) add("fonts", "all screens", `${fl.length} fonts: ` + fl.map(([f, v]) => `${f} (${v.n})`).join(", "));
  const sl = Object.entries(sizes).filter(([, v]) => v.n >= 2).sort((a, b) => +a[0] - +b[0]);
  if (sl.length > (U.maxSizes || 10)) add("sizes", "all screens", `${sl.length} text sizes: ` + sl.map(([z, v]) => `${z}px (${v.n})`).join(", "));
  // Same label, different look on different screens.
  const by = new Map();
  const lookKey = (c) => `${c.fill || "no fill"} · text ${c.color} · ${c.size}px · round ${c.radius} · about ${Math.round(Math.pow(1.3, Math.round(Math.log(c.h) / Math.log(1.3))))}px tall`;
  for (const { screen, looks } of all) for (const c of looks.controls) {
    if (c.nav || c.field || c.current || !c.label || c.label.length > 30) continue;
    const m = by.get(c.label) || new Map(); by.set(c.label, m);
    const k = lookKey(c); if (!m.has(k)) m.set(k, new Set()); m.get(k).add(screen);
  }
  for (const [lab, m] of by) { const screens = new Set([...m.values()].flatMap((s) => [...s])); if (m.size > 1 && screens.size > 1) add("look-varies", `"${lab}"`, [...m].map(([k, s]) => `${k} — ${[...s].join(", ")}`).join("  |  ")); }
  // Close buttons.
  const CLOSE = /^(✕|×|x|close|cancel|dismiss)$/i;
  const closes = new Map();
  for (const { screen, looks } of all) for (const c of looks.controls) if (CLOSE.test(c.label)) { const k = `${Math.round(c.w / 4) * 4}×${Math.round(c.h / 4) * 4}`; if (!closes.has(k)) closes.set(k, new Set()); closes.get(k).add(screen); }
  if (closes.size > 2) add("close-varies", "close buttons", [...closes].map(([k, s]) => `${k}px — ${[...s].join(", ")}`).join("  |  "));
  // The main button of each screen.
  const mains = new Map();
  for (const { screen, looks } of all) { const c = looks.primary != null && looks.controls[looks.primary]; if (!c || !c.fill) continue; const k = `${c.fill} · round ${c.radius}`; if (!mains.has(k)) mains.set(k, []); mains.get(k).push(`${screen} ("${c.label}")`); }
  if (mains.size > 2) add("main-varies", "main buttons", [...mains].map(([k, s]) => `${k} — ${s.join(", ")}`).join("  |  "));
  // Nearly the same colour.
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const cl = Object.keys(colors).filter((c) => !c.includes("/"));
  const pairs = [];
  for (let i = 0; i < cl.length; i++) for (let j = i + 1; j < cl.length; j++) { const a = rgb(cl[i]), b = rgb(cl[j]); const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); if (d > 0 && d <= 6) pairs.push(`${cl[i]} (${colors[cl[i]].n}) ≈ ${cl[j]} (${colors[cl[j]].n})`); }
  if (pairs.length) add("near-colours", "text colours", pairs.slice(0, 12).join(" · "));
  return out;
}

async function main(argv = process.argv.slice(2), o = {}) {
  if (has(argv, "--help") || argv[0] === "help") { console.log(fs.readFileSync(__filename, "utf8").split("*/")[0].replace(/^\/\*\s*/, "")); return 0; }
  const root = project.findRoot(opt(argv, "--root") || o.root || process.cwd());
  const adapter = project.loadAdapter(root, opt(argv, "--game"));
  const U = adapter.ui;
  const say = has(argv, "--quiet") ? () => {} : (x) => console.log(x);
  if (!U || !(U.screens || []).length) { say("No ui block with screens in the adapter (adapter.ui.screens) — nothing to look at."); return 2; }
  const only = new Set((opt(argv, "--only") || "pictures,screens,text,consistency").split(","));
  const pick = opt(argv, "--screens"); const want = pick ? pick.split(",").map((s) => s.trim().toLowerCase()) : null;
  const screens = U.screens.filter((s) => !want || want.some((w) => s.name.toLowerCase().includes(w)));
  const ai = argv.indexOf("--approve"); const approve = ai >= 0; const approveName = approve && argv[ai + 1] && !argv[ai + 1].startsWith("--") ? argv[ai + 1].toLowerCase() : null;
  if (approve) only.add("pictures");
  const seed = parseInt(opt(argv, "--seed", "4242"), 10);
  const outDir = path.resolve(root, opt(argv, "--out") || path.join("bots", "reports", "ui"));
  const appr = path.resolve(root, U.approved || path.join("bots", "approved", "ui"));
  fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
  const sizes = U.sizes || SIZES, odd = U.odd || ODD, themes = Object.keys(U.themes || THEMES);
  const mode = pickMode(adapter, U);
  const { server, url } = await serve(project.appRoot(root, adapter));
  const browser = await launch();
  const results = [];
  let store = {};
  try {
    if (U.setup) {
      const { page } = await preparePage(browser, adapter, mode, seed, FREEZE);
      await page.addInitScript(OBSERVE);
      await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "load" }); await ready(page, 300);
      await U.setup(makeU(page, adapter)); await ready(page, 300);
      store = await dump(page); await page.close();
    }
    const jobs = []; for (const sc of screens) themes.forEach((t, k) => jobs.push({ sc, t, first: k === 0 }));
    let next = 0;
    const ctx = { browser, adapter, U, url, mode, seed, store, outDir, sizes, odd, only };
    const worker = async () => { while (next < jobs.length) { const j = jobs[next++]; const r = await oneScreen(ctx, j.sc, j.t, j.first); results.push(r); say(`  ${j.sc.name} · ${j.t}: ${r.pictures.length} pictures, ${r.findings.filter((f) => f.sev !== "note").length} problems`); } };
    await Promise.all(Array.from({ length: Math.min(jobs.length, parseInt(opt(argv, "--parallel", "3"), 10)) }, worker));

    // Pictures against the approved ones.
    const cmp = await browser.newPage();
    const pics = results.flatMap((r) => r.pictures).sort((a, b) => a.file.localeCompare(b.file));
    const picFindings = [];
    fs.mkdirSync(path.join(outDir, "diff"), { recursive: true }); fs.mkdirSync(path.join(outDir, "was"), { recursive: true });
    for (const p of pics) {
      const was = path.join(appr, p.file), now = path.join(outDir, p.shot);
      const f = (kind, detail, trail) => picFindings.push({ kind, sev: KIND[kind][0], message: KIND[kind][1], screen: p.screen, where: `${p.screen} · ${p.theme} · ${p.size}`, detail, trail, pic: p });
      if (!fs.existsSync(was)) { p.status = "new"; f("picture-new", "approve it once it looks right: npx play-bots ui --approve " + JSON.stringify(p.screen), [{ shot: p.shot, label: "now" }]); continue; }
      fs.copyFileSync(was, path.join(outDir, "was", p.file)); p.was = "was/" + p.file;
      const d = await compare(cmp, was, now, U.tolerance || 40);
      if (d.size) { p.status = "changed"; f("picture-changed", `the picture's size changed (${d.size})`, [{ shot: p.was, label: "approved" }, { shot: p.shot, label: "now" }]); continue; }
      const frac = d.n / d.total;
      if (frac <= (U.threshold ?? 0.001)) { p.status = "same"; continue; }
      p.status = "changed"; p.diff = "diff/" + p.file; p.diff = p.diff.replace(/\.jpg$/, ".png"); fs.writeFileSync(path.join(outDir, p.diff), Buffer.from(d.png.split(",")[1], "base64"));
      f("picture-changed", `${(frac * 100).toFixed(2)}% of the picture differs (${d.n} pixels, in the box ${d.box.join(",")})`, [{ shot: p.was, label: "approved" }, { shot: p.shot, label: "now" }, { shot: p.diff, label: "difference" }]);
    }
    await cmp.close();
    // Approved pictures of screens no longer listed.
    const listed = new Set(U.screens.map((s) => slug(s.name)));
    const stale = fs.existsSync(appr) ? fs.readdirSync(appr).filter((f) => /\.(png|jpg)$/.test(f) && !listed.has(f.split(".")[0])) : [];
    for (const s of stale) picFindings.push({ kind: "picture-stale", sev: "note", message: KIND["picture-stale"][1], where: s, detail: approve && !approveName ? "removed" : "remove with npx play-bots ui --approve" });

    // Approving: the pictures taken now become the approved ones.
    let approved = 0;
    if (approve) {
      fs.mkdirSync(appr, { recursive: true });
      for (const p of pics) if (!approveName || p.screen.toLowerCase().includes(approveName)) { if (p.status !== "same") { fs.copyFileSync(path.join(outDir, p.shot), path.join(appr, p.file)); approved++; } p.approved = true; }
      if (!approveName) for (const s of stale) fs.rmSync(path.join(appr, s), { force: true });
    }
    const pf = picFindings.filter((f) => !(f.pic && f.pic.approved));
    const looks = results.filter((r) => r.looks).map((r) => ({ screen: r.screen, looks: r.looks }));
    const cons = only.has("consistency") && looks.length ? consistency(looks, U) : [];
    const accept = U.accept || [];
    const isAcc = (f) => accept.find((a) => a.kind === f.kind && (!a.screen || new RegExp(a.screen, "i").test(f.where || f.screen || "")));
    // The same layout problem at several sizes or themes: one card, counted.
    const merged = new Map();
    for (const f of results.flatMap((r) => r.findings).concat(pf, cons)) {
      const acc = isAcc(f); if (acc) { f.accepted = acc.why || "accepted"; }
      const k = f.kind + "|" + (f.screen || f.where) + "|" + String(f.detail).replace(/\d+px/g, "#px") + (f.longer ? "|L" : "") + (f.pic ? "|" + f.pic.file : "");
      if (merged.has(k)) { const m = merged.get(k); m.count++; if (f.size && !m.sizes.includes(f.size)) m.sizes.push(f.size); } else merged.set(k, { ...f, count: 1, sizes: f.size ? [f.size] : [] });
    }
    const rank = { fail: 0, warn: 1, note: 2 };
    const list = [...merged.values()].map((f) => ({ ...f, where: f.sizes && f.sizes.length > 1 ? `${f.screen} · ${f.sizes.join(", ")}` : f.where })).sort((a, b) => (a.accepted ? 1 : 0) - (b.accepted ? 1 : 0) || rank[a.sev] - rank[b.sev]);
    const live = list.filter((f) => !f.accepted);
    const fails = live.filter((f) => f.sev === "fail");

    // Report.
    const sum = { at: new Date().toISOString(), game: adapter.name || adapter._game, seed, screens: screens.length, pictures: pics.length, same: pics.filter((p) => p.status === "same").length, changed: pics.filter((p) => p.status === "changed").length, fresh: pics.filter((p) => p.status === "new").length, approved, findings: list.map(({ trail, pic, ...f }) => f) };
    fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify(sum, null, 1));
    const changedRows = pics.filter((p) => p.status !== "same").map((p) => `<tr><td>${P.esc(p.screen)}<br><small>${P.esc(p.theme)} · ${P.esc(p.size)} · ${p.status}${p.approved ? " · approved now" : ""}</small></td><td>${p.was ? `<a href="${P.esc(p.was)}"><img src="${P.esc(p.was)}"></a>` : "<small>none</small>"}</td><td><a href="${P.esc(p.shot)}"><img src="${P.esc(p.shot)}"></a></td><td>${p.diff ? `<a href="${P.esc(p.diff)}"><img src="${P.esc(p.diff)}"></a>` : ""}</td></tr>`).join("");
    const gallery = screens.map((sc) => `<details><summary>${P.esc(sc.name)}</summary><div class="gal">${pics.filter((p) => p.screen === sc.name).map((p) => `<figure><a href="${P.esc(p.shot)}"><img loading="lazy" src="${P.esc(p.shot)}"></a><figcaption>${P.esc(p.theme)} · ${P.esc(p.size)} · ${p.status}</figcaption></figure>`).join("")}</div></details>`).join("");
    const html = P.frame(`UI — ${sum.game}`, `<style>.cmp img{width:220px;border:1px solid #ccc;border-radius:6px}.cmp td{vertical-align:top}.gal{display:flex;flex-wrap:wrap;gap:8px}.gal figure{margin:0;width:180px}.gal img{width:180px;border:1px solid #ccc;border-radius:6px}.gal figcaption{font-size:11px;color:#555}</style>
<h1>How it looks — ${P.esc(sum.game)}</h1>
<p>${P.esc(sum.at)} · ${screens.length} screens · themes ${themes.join(", ")} · sizes ${Object.keys(sizes).join(", ")} · odd screens ${Object.keys(odd).join(", ")} · seed ${seed}</p>
<p><span class="big">${sum.same}/${pics.length}</span> pictures as approved · <b>${sum.changed}</b> changed · <b>${sum.fresh}</b> new${approved ? ` · <b>${approved}</b> approved now` : ""} · <b>${fails.length}</b> fail · <b>${live.filter((f) => f.sev === "warn").length}</b> warn</p>
${changedRows ? `<section><h2>Pictures to look at</h2><p>Approved | now | difference (red). Happy with the new look? <code>npx play-bots ui --approve</code> (all) or <code>--approve "screen name"</code>.</p><table class="cmp"><tr><th>screen</th><th>approved</th><th>now</th><th>difference</th></tr>${changedRows}</table></section>` : ""}
<section><h2>Findings</h2>${live.filter((f) => !f.kind.startsWith("picture-c") && f.kind !== "picture-new").map((f) => P.card(f)).join("") || "<p>None.</p>"}</section>
${list.some((f) => f.accepted) ? `<section><h2>Accepted</h2>${list.filter((f) => f.accepted).map((f) => P.card({ ...f, sev: "note", detail: f.detail + " — accepted: " + f.accepted })).join("")}</section>` : ""}
<section><h2>Every picture</h2>${gallery}</section>`);
    fs.writeFileSync(path.join(outDir, "index.html"), html);
    const worse = opt(argv, "--only") || pick ? [] : require("./trends").record(root, "ui", { at: sum.at, pictures: pics.length, same: sum.same, changed: sum.changed, fresh: sum.fresh, fails: fails.length, warns: live.filter((f) => f.sev === "warn").length });
    if (worse.length) say(require("./trends").say(worse));
    say(`\n${sum.same}/${pics.length} pictures as approved · ${sum.changed} changed · ${sum.fresh} new${approved ? ` · ${approved} approved now` : ""} · ${fails.length} fail · ${live.filter((f) => f.sev === "warn").length} warn\n` + live.slice(0, 14).map((f) => `  ${f.sev === "fail" ? "✗" : f.sev === "warn" ? "!" : "·"} ${f.message} — ${f.where}: ${String(f.detail).slice(0, 150)}${f.count > 1 ? ` (×${f.count})` : ""}`).join("\n") + `\nReport: ${path.relative(process.cwd(), path.join(outDir, "index.html"))}`);
    return fails.length ? 1 : 0;
  } finally { await browser.close(); server.close(); }
}

module.exports = { main, compare, consistency, slug };
