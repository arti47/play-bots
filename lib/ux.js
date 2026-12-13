/* lib/ux.js — play-bots ux: is the app easy to use? Personas (core/ux/personas.js) play the
   adapter's UX tasks through the real screen — tapping what a person would tap, by its visible
   label — and after every tap the screen is checked (core/ux/checks.js): dead ends, a result with
   no way on, no clear next step, too many choices, jargon, reading level, tap-target size, thumb
   reach, what catches the eye, contrast, cut-off labels, sideways scrolling, dead taps, rage taps,
   wandering, slow responses, missing feedback, accessibility (axe). Tasks are timed and their taps
   counted against budgets. Interruptions (reload, a week later, a phone call), undo of mistakes,
   chaos behaviour, slow network, display zoom, colour-blind and low-light filters, a screen-reader
   reading order and an app-update check are all part of the run.

     play-bots ux [options]                 run the UX suite, write bots/reports/ux/index.html
       --personas quick|all|id,id           who plays (default quick: newbie, impatient, rules-veteran, large-text)
       --tasks id,id                        only these tasks
       --variant a,b                        A/B: run each variant (adapter ux.variants) and compare
       --browser chromium|webkit|firefox    browser engine (default chromium)
       --update-baseline                    accept today's screenshots as the baseline for visual changes
       --video                              record a video per persona and task
       --no-axe  --no-interrupt  --no-update-check  --no-learn
       --seed N  --out dir  --game g  --root dir  --quiet
     play-bots ux replay <run-id> [--video] [--shrink]    replay one persona×task (from results.json); --shrink cuts it to the shortest tap list that still shows the finding
     play-bots ux stuck <capture.json>      check a screen someone saved with the "I'm stuck" button
     play-bots ux install-stuck             copy the "I'm stuck" button into bots/ and print how to load it
     play-bots ux compare <dirA> <dirB>     compare two UX reports (A/B, or before/after)
     play-bots ux drive …                   the AI stranger's screen-only driver (play-bots ux drive help)
   Exit: 0 clean · 1 a fail finding or a budget broken · 2 bad input.                                  */
const fs = require("fs");
const path = require("path");
const { serve, seedScript } = require("../core/env");
const { Screen } = require("../core/screen");
const { rng } = require("../core/rng");
const OBSERVE = require("../core/ux/observe");
const { checkScreen, ease, KINDS, sevOf } = require("../core/ux/checks");
const PERSONAS = require("../core/ux/personas");
const project = require("./project");

KINDS["no-update-prompt"] = ["warn", "After a new version was deployed, the app never told the player"];
KINDS["late-in-reading-order"] = ["warn", "A screen reader reaches the main action late"];
KINDS["unvisited"] = ["note", "A screen the adapter lists was never reached by any task"];

const dumpStorage = (page) => page.evaluate(() => { const o = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } } catch (_) {} return o; }).catch(() => ({}));
// Saved data lost: keys gone, or a big value cut to under half.
function lostData(before, after) {
  const out = [];
  for (const [k, v] of Object.entries(before)) {
    if (/^(pb\.|bots\.)/.test(k)) continue;
    if (!(k in after)) out.push(`"${k}" is gone`);
    else if (String(v).length > 200 && String(after[k]).length < String(v).length / 2) out.push(`"${k}" shrank from ${String(v).length} to ${String(after[k]).length} chars`);
  }
  return out;
}

const INTERRUPTS = ["reload", "week-later", "call", "rotate", "offline"];
const LEARNER = "newbie";      // who does each task three times (the learning curve)

function opt(argv, name, def) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def; }
const has = (argv, f) => argv.includes(f);

async function launchEngine(name) {
  const pw = require("playwright-core");
  if (!name || name === "chromium") return require("../core/env").launch();
  try { return await pw[name].launch({ headless: true }); }
  catch (e) { throw Object.assign(new Error(`The ${name} browser isn't installed here (${e.message.split("\n")[0]}). Install it with: npx playwright@${require("playwright-core/package.json").version} install ${name}`), { exitCode: 2 }); }
}

const dangerStyle = (p) => {
  const css = [];
  if (p.filter) css.push(`html{filter:${p.filter} !important}`);
  // Larger text the way phones and browsers do it: the root font size (rem-based layouts grow; px text doesn't — a finding in itself).
  if (p.fontScale && p.fontScale !== 1) css.push(`html{font-size:${Math.round(p.fontScale * 100)}% !important}`);
  return css.length ? `(() => { const s = document.createElement("style"); s.textContent = ${JSON.stringify(css.join("\n"))}; const put = () => (document.head || document.documentElement).appendChild(s); if (document.documentElement) put(); document.addEventListener("DOMContentLoaded", put); })();` : null;
};

// One persona playing one task. Returns { metrics, findings, steps, log }.
async function playTask({ browser, url, adapter, persona, task, seed, outDir, variant, video, opts, baselineDir, axeSrc, script }) {
  const ux = adapter.ux || {};
  const r = rng(seed);
  const vp = persona.viewport;
  const context = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, reducedMotion: persona.reducedMotion || "reduce", serviceWorkers: "block", hasTouch: vp.width < 800, ...(video ? { recordVideo: { dir: path.join(outDir, "video"), size: vp } } : {}) });
  const page = await context.newPage();
  if (adapter.blockRoutes) for (const pat of adapter.blockRoutes) await page.route(pat, (rt) => rt.abort());
  await page.addInitScript(seedScript(seed));
  if (adapter.initScript && !(adapter.ux || {}).firstLaunch) await page.addInitScript(adapter.initScript(adapter.modes[0]));
  if (ux.level) { const s = ux.level(persona.level); if (s) await page.addInitScript(s); }
  if (variant && ux.variants && ux.variants[variant]) await page.addInitScript(ux.variants[variant]);
  if (ux.initScript) await page.addInitScript(ux.initScript);
  const st = dangerStyle(persona); if (st) await page.addInitScript(st);
  await page.addInitScript(OBSERVE);
  const INT = opts.interrupt || null;
  if (INT && INT.kind === "week-later") await page.clock.install({ time: new Date() }).catch(() => {});
  if (persona.network === "slow" && browser.browserType().name() === "chromium") { const cdp = await context.newCDPSession(page); await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 60 * 1024, uploadThroughput: 30 * 1024 }); }
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push("console: " + m.text()); });
  const cfg = { route: ux.route || (adapter.drive && adapter.drive.route) || null, nav: ux.nav, help: ux.help, explained: ux.explained, result: ux.result, dialog: ux.dialog, screen: ux.screen };
  const t0 = Date.now();
  await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "load" });
  await page.evaluate(() => window.__ux.settle(200, 4000));
  const loadMs = Date.now() - t0;
  const findings = [], steps = [], log = [];
  const seen = new Set();
  let taps = 0, n = 0, helpOpens = 0, afterResult = false, axeDone = new Set();
  const tapRecs = [];
  let lastChaos = null;
  const path_ = [];
  const shotDir = path.join(outDir, "shots"); fs.mkdirSync(shotDir, { recursive: true });
  const tag = `${persona.id}-${task.id}${variant ? "-" + variant : ""}`;
  const snap = () => page.evaluate((c) => window.__ux.snapshot(c), cfg);
  // Findings the adapter accepted (ux.accept) are skipped wherever they come from — screen checks or the run itself.
  const accepted = (f) => (ux.accept || []).some((a) => (a.kind || a) === f.kind && (!a.screen || new RegExp(a.screen, "i").test(f.screen || "")));
  const add = (f, step) => { if (accepted(f)) return; const key = f.kind + "|" + f.screen + "|" + (f.detail || "").slice(0, 60); if (seen.has(key)) return; seen.add(key); findings.push({ ...f, sev: f.sev || sevOf(f.kind), message: f.message || (KINDS[f.kind] || [, f.kind])[1], persona: persona.id, task: task.id, variant: variant || "", step: step != null ? step : n, shot: steps.length ? steps[steps.length - 1].shot : null }); };
  async function look(label, extra = {}) {
    const s = await snap();
    const file = path.join(shotDir, `${tag}-${String(++n).padStart(2, "0")}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    const step = { n, label, screen: s.signature, shot: path.relative(outDir, file), taps: await page.evaluate(() => window.__ux.taps.splice(0)), primary: s.primary != null ? s.controls[s.primary].label : null, choices: s.controls.filter((c) => !c.nav && !c.disabled && !c.field && c.label).length, ease: 100, ...extra };
    steps.push(step);
    const fs_ = checkScreen(s, persona, ux, { afterResult });
    fs_.forEach((f) => add(f));
    step.ease = ease(fs_);
    step.findings = fs_.map((f) => f.kind);
    // Visual change against the accepted baseline.
    if (baselineDir) { const b = path.join(baselineDir, path.basename(file)); if (opts.updateBaseline) { fs.mkdirSync(baselineDir, { recursive: true }); fs.copyFileSync(file, b); } else if (fs.existsSync(b)) { const d = await pixelDiff(browser, b, file); step.diff = d; if (d > 0.02) add({ kind: "visual-change", screen: s.signature, detail: `${Math.round(d * 100)}% of pixels changed since the baseline (${path.relative(process.cwd(), b)})` }); } }
    // Accessibility (axe), once per screen.
    if (axeSrc && !axeDone.has(s.signature)) { axeDone.add(s.signature); const res = await page.evaluate(async (src) => { if (!window.axe) (0, eval)(src); const r = await window.axe.run(document, { resultTypes: ["violations"], runOnly: ["wcag2a", "wcag2aa", "best-practice"] }); return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, where: v.nodes.slice(0, 2).map((x) => x.target.join(" ")).join(" · ") })); }, axeSrc).catch(() => []);
      for (const v of res) add({ kind: v.impact === "serious" || v.impact === "critical" ? "a11y-serious" : "a11y", screen: s.signature, detail: `${v.id}: ${v.help} (${v.n}×) — ${v.where}` }); }
    // Screen reader: how far down the reading order is the main action?
    if (persona.id === "screen-reader" && s.primary != null) { // With a dialog open, a screen reader is inside it (aria-modal): read the dialog, not the page behind.
      const dsel = ux.dialog || "[role=dialog], dialog[open], .modal-card";
      // Without a dialog, a screen-reader user jumps to the main region (a landmark) and reads from there.
      const hasMain = await page.evaluate(() => !!document.querySelector("main, [role=main]")).catch(() => false);
      const tree = await (s.dialog ? page.locator(dsel).last() : hasMain ? page.locator("main, [role=main]").first() : page.locator("body")).ariaSnapshot().catch(() => ""); const lines = tree.split("\n").filter((l) => /- (button|link|textbox|combobox|tab|checkbox)/.test(l)); const want = s.controls[s.primary].label.toLowerCase().slice(0, 20); const at = lines.findIndex((l) => l.toLowerCase().includes(want)); if (at > 12) add({ kind: "late-in-reading-order", screen: s.signature, detail: `"${s.controls[s.primary].label}" is control #${at + 1} in reading order` }); }
    path_.push(s.signature);
    // Wandering: A → B → A → B.
    const k = path_.length; if (k >= 4 && path_[k - 1] === path_[k - 3] && path_[k - 2] === path_[k - 4] && path_[k - 1] !== path_[k - 2]) add({ kind: "wander", screen: s.signature, detail: `${path_[k - 2]} ⇄ ${path_[k - 1]}` });
    return s;
  }
  // Chaos and persona behaviours, seeded.
  async function disturb() {
    const b = persona.behaviour || {};
    if (b.back && r.chance(0.15)) { log.push({ chaos: "back" }); await page.keyboard.press("Escape").catch(() => {}); await page.waitForTimeout(150); return "back"; }
    if (b.rotate && r.chance(0.12)) { log.push({ chaos: "rotate" }); await page.setViewportSize({ width: vp.height, height: vp.width }); await page.waitForTimeout(150); await look("rotated"); await page.setViewportSize(vp); await page.waitForTimeout(150); return "rotate"; }
    if (b.reload && r.chance(0.12)) { log.push({ chaos: "reload" }); await page.reload({ waitUntil: "load" }); await page.evaluate(() => window.__ux.settle(200, 4000)); const s = await look("after reload"); if (!s.headings.length && s.primary == null) add({ kind: "lost-place", screen: s.signature, detail: "After a reload: no heading and no clear next step" }); return "reload"; }
    return null;
  }
  async function press(target, o = {}) {
    let box = null, label = "";
    if (typeof target === "string") { box = await page.evaluate(([t, a]) => window.__ux.find(t, { anywhere: a }), [target, !!o.anywhere]); label = target; }
    else if (target && (target.tag || target.css)) { const scr = new Screen(page, adapter.screenMap || {}); const sel = target.css || scr.sel(target.tag, target.where); const el = await page.$(`${sel} >> visible=true`).catch(() => null); if (el) { await el.scrollIntoViewIfNeeded().catch(() => {}); const bb = await el.boundingBox(); if (bb) box = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2, label: (await el.innerText().catch(() => "")).trim().slice(0, 60) }; } label = target.label || target.tag || target.css; }
    else if (typeof target === "number") { box = await page.evaluate((i) => window.__ux.tapAt(i), target); label = box ? box.label : "#" + target; }
    return { box, label };
  }
  // Keyboard only: Tab until the control has focus (counting presses), check the focus is visible, press Enter.
  const CTRLSEL = "button, a[href], [role=button], [role=tab], [role=link], summary, input, select, textarea, [tabindex]:not([tabindex='-1'])";
  async function byKeyboard(box) {
    // The control under the finger; found again if the app redraws it meanwhile (the same place, a new element).
    // (If something sits on top of it there — a notice — find it by its label instead.)
    const grab = () => page.evaluateHandle(([x, y, sel, lab]) => {
      const name = (e) => (e.getAttribute("aria-label") || e.innerText || e.value || "").replace(/\s+/g, " ").trim();
      const e = document.elementFromPoint(x, y); const c = e && e.closest(sel);
      if (c && (!lab || name(c).startsWith(lab.slice(0, 12)))) return c;
      const all = [...document.querySelectorAll(sel)].filter((n) => n.getClientRects().length);
      return all.find((n) => name(n) === lab) || all.find((n) => lab && name(n).startsWith(lab.slice(0, 12))) || c || e;
    }, [box.x, box.y, CTRLSEL, box.label || ""]);
    let t = await grab();
    // The control and its first few insides (a focus ring is often drawn on an inner part).
    const look1 = (el) => page.evaluate((e) => [e, ...e.querySelectorAll("*")].slice(0, 6).map((n) => { const s = getComputedStyle(n); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.backgroundColor, s.borderColor, s.color, s.textDecorationLine].join("|"); }).join("/"), el).catch(() => "");
    const style0 = await look1(t);
    // Focus on the control, or — when it is left out of the Tab order (roving focus: a tab list, radio group, menu,
    // list box or toolbar is one stop, arrows inside) — on its group.
    const where = async () => { if (!(await page.evaluate((e) => !!(e && e.isConnected), t).catch(() => false))) t = await grab(); return whereIn(); };
    const whereIn = () => page.evaluate((e) => { const a = document.activeElement; if (!a || !e) return 0; if (a === e || e.contains(a)) return 2; if (e.tabIndex >= 0 && !e.matches("[role=tab],[role=radio],[role=menuitem],[role=option]")) return 0; const g = e.closest("[role=tablist],[role=radiogroup],[role=menu],[role=menubar],[role=listbox],[role=toolbar]"); return g && g.contains(a) ? 1 : 0; }, t).catch(() => 0);
    const start = await page.evaluateHandle(() => document.activeElement);
    // A keyboard user goes either way (Tab, or Shift+Tab to what sits at the end of the page): the shorter one counts.
    // Far is a warning; never reached in 200 presses either way is a fail.
    const walk = async (key) => { let n = 0; while (!(await where()) && n < 200) { await page.keyboard.press(key); n++; } return (await where()) ? n : null; };
    let n = await walk("Tab");
    if (n == null || n > (ux.maxTabs || 25)) {
      await page.evaluate((e) => { if (e && e.focus && e !== document.body) e.focus(); else { document.activeElement && document.activeElement.blur && document.activeElement.blur(); } }, start).catch(() => {});
      const m = await walk("Shift+Tab");
      if (m != null && (n == null || m < n)) n = m; else if (n != null) { await page.evaluate((e) => e && e.focus && e.focus(), start).catch(() => {}); await walk("Tab"); }
    }
    for (let k = 0; (await where()) === 1 && k < 20; k++) await page.keyboard.press(k < 10 ? "ArrowRight" : "ArrowDown");
    const sig = (await snap()).signature;
    if ((await where()) !== 2) { add({ kind: "not-keyboard", screen: sig, detail: `"${box.label}" never got focus (200 Tab presses each way${n != null ? ", then arrow keys in its group" : ""})` }); await page.mouse.click(box.x, box.y); return; }
    if (n > (ux.maxTabs || 25)) add({ kind: "far-by-keyboard", screen: sig, detail: `"${box.label}": ${n} Tab presses` });
    if (n > 0 && style0 && (await look1(t)) === style0) add({ kind: "no-focus-ring", screen: sig, detail: `"${box.label}" looks the same with focus` });
    const kind = await page.evaluate((e) => (e.tagName === "INPUT" && /checkbox|radio/.test(e.type) ? "space" : "enter"), t).catch(() => "enter");
    await page.keyboard.press(kind === "space" ? "Space" : "Enter");
  }
  // An interruption part-way through (opts.interrupt): saved data must survive, the screen must say where you are, and the task carry on.
  let interrupted = null, blankTyped = false;
  async function interrupt() {
    const kind = INT.kind, before = await dumpStorage(page), was = (await snap()).signature;
    log.push({ interrupt: kind });
    if (kind === "reload") await page.reload({ waitUntil: "load" });
    if (kind === "week-later") { await page.clock.fastForward("168:00:00").catch(() => {}); await page.reload({ waitUntil: "load" }); }
    if (kind === "call") { await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); dispatchEvent(new Event("pagehide")); }); await page.waitForTimeout(800); await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true }); Object.defineProperty(document, "hidden", { value: false, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); dispatchEvent(new Event("pageshow")); }); }
    if (kind === "rotate") { await page.setViewportSize({ width: vp.height, height: vp.width }); await page.waitForTimeout(300); await look("turned sideways"); await page.setViewportSize(vp); }
    if (kind === "offline") { await context.setOffline(true); await page.waitForTimeout(1500); await context.setOffline(false); }
    await page.evaluate(() => window.__ux.settle(200, 4000)).catch(() => {});
    const s = await look("after: " + kind);
    const gone = lostData(before, await dumpStorage(page));
    if (gone.length) add({ kind: "lost-work", screen: s.signature, detail: `${kind}: ${gone.slice(0, 3).join("; ")}` });
    if (!s.headings.length && s.primary == null) add({ kind: "lost-place", screen: s.signature, detail: `After ${kind}: no heading and no clear next step` });
    interrupted = { kind, at: taps, before: was, after: s.signature, primary: s.primary != null ? s.controls[s.primary].label : null, lostWork: gone.length > 0, lost: !s.headings.length && s.primary == null, shot: steps[steps.length - 1].shot };
    lastChaos = { what: kind, at: taps };
  }
  const u = {
    page, persona, task, rng: r, variant, attempt: 1,
    async tap(target, o = {}) {
      if (INT && !interrupted && taps >= INT.at) await interrupt();
      const chaos = await disturb(); if (chaos) lastChaos = { what: chaos, at: taps };
      await page.waitForTimeout(persona.pauseMs != null ? persona.pauseMs : 350);   // a person looks before tapping
      const { box, label } = await press(target, o);
      log.push({ tap: typeof target === "string" ? target : (target && (target.label || target.tag || target.css)) || target });
      // Lost right after the persona's own disturbance (a reload, going back): the task script can't
      // carry on, but that's "where am I?", not a missing control — a warning, and the task stops.
      const afterChaos = lastChaos && taps - lastChaos.at <= 2;
      if (!box && afterChaos) { const s = await snap(); add({ kind: "lost-place", screen: s.signature, detail: `After ${{ back: "going back", reload: "a reload", rotate: "turning the phone", "week-later": "a week away", call: "a phone call", offline: "losing the connection" }[lastChaos.what] || lastChaos.what}, "${label}" wasn't on screen. On screen: ${s.controls.filter((c) => !c.disabled && c.label).slice(0, 10).map((c) => c.label).join(" · ")}` }); throw Object.assign(new Error("lost: " + label), { uxStall: true, lost: true }); }
      if (!box) { const s = await snap(); add({ kind: "stall", screen: s.signature, detail: `Couldn't find "${label}"${o.why ? " — " + o.why : ""}. On screen: ${s.controls.filter((c) => !c.disabled && c.label).slice(0, 12).map((c) => c.label).join(" · ")}` }); if (!o.soft) throw Object.assign(new Error("stall: " + label), { uxStall: true }); return false; }
      if (box.covered && afterChaos) add({ kind: "lost-place", screen: (await snap()).signature, detail: `After ${lastChaos.what}: wanted "${box.label || label}", but "${box.covered}" is on top of it` });
      else if (box.covered) add({ kind: "blocked", screen: (await snap()).signature, detail: `Wanted to tap "${box.label || label}", but "${box.covered}" is on top of it — the tap lands on that instead` });
      if (o.help || (ux.help && await page.evaluate(([x, y, sel]) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest(sel)); }, [box.x, box.y, ux.help]).catch(() => false))) helpOpens++;
      const before = await page.evaluate(() => window.__ux.hash());
      const t = Date.now();
      // A phone persona taps with a finger (touch events), a desktop one clicks.
      const press1 = () => (persona.keyboard ? byKeyboard(box) : vp.width < 800 ? page.touchscreen.tap(box.x, box.y) : page.mouse.click(box.x, box.y));
      await press1();
      if ((persona.behaviour || {}).doubleTap && r.chance(0.3)) { await press1(); log.push({ chaos: "double-tap" }); }
      const settled = await page.evaluate(() => window.__ux.settle(160, 3000));
      taps++;
      const after = await page.evaluate(() => window.__ux.hash());
      const ms = Date.now() - t;
      tapRecs.push({ t, x: box.x, y: box.y, changed: before !== after });
      // Tapping the tab you're already on (aria-current / aria-selected) rightly does nothing.
      const current = before === after && await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); const c = e && e.closest("[aria-current]:not([aria-current=false]),[aria-selected=true]"); return !!c; }, [box.x, box.y]).catch(() => false);
      if (before === after && !o.mayDoNothing && !current) add({ kind: "dead-tap", screen: (await snap()).signature, detail: `Tapping "${box.label || label}" changed nothing` });
      if (settled > (ux.slowMs || 1200)) add({ kind: "slow", screen: (await snap()).signature, detail: `"${box.label || label}" took ${settled} ms to settle` });
      afterResult = !!o.result;
      await look(box.label || label, { ms });
      afterResult = false;
      return true;
    },
    async type(target, text, o = {}) {
      const odd = (persona.behaviour || {}).oddInput && o.odd !== false ? r.pick(["", " ", "x".repeat(300), "🐉🎲✨", "-5", "<b>bold</b>", "Ünïcødé ñame"]) : text;
      const sel = typeof target === "string" && !/^[.#[]/.test(target) ? null : target;
      const ok = await page.evaluate(([lab, css, v]) => {
        const vis = (e) => e && e.getClientRects().length;
        const fields = [...document.querySelectorAll(css || "input:not([type=hidden]), textarea")].filter(vis);
        let f = css ? fields[0] : fields.find((e) => (e.placeholder || "").toLowerCase().includes(lab.toLowerCase()) || (e.getAttribute("aria-label") || "").toLowerCase().includes(lab.toLowerCase()) || (e.labels && [...e.labels].some((l) => l.textContent.toLowerCase().includes(lab.toLowerCase()))));
        if (!f) return false;
        const proto = f.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(f, v); f.dispatchEvent(new Event("input", { bubbles: true })); f.dispatchEvent(new Event("change", { bubbles: true })); return true;
      }, [sel ? "" : target, sel, odd]);
      log.push({ type: target, text: odd }); blankTyped = !String(odd).trim();
      if (!ok) { add({ kind: "stall", screen: (await snap()).signature, detail: `No field "${target}"` }); if (!o.soft) throw Object.assign(new Error("stall: field " + target), { uxStall: true }); }
      return ok;
    },
    async choose(selectCss, option) { const ok = await page.evaluate(([css, o]) => { const s = [...document.querySelectorAll(css || "select")].find((e) => e.getClientRects().length); if (!s) return false; const x = [...s.options].find((p) => p.value === o || p.textContent.trim().toLowerCase().includes(String(o).toLowerCase())); if (!x) return false; s.value = x.value; s.dispatchEvent(new Event("change", { bubbles: true })); return true; }, [selectCss, option]); log.push({ choose: option }); if (!ok) add({ kind: "stall", screen: (await snap()).signature, detail: `No option "${option}"` }); return ok; },
    // The action must show visible feedback: text or a CSS match within 2.5 s.
    // (After the chaos persona typed nothing, the app rightly does nothing: no feedback expected.)
    async expect(what, why) { if (blankTyped) { blankTyped = false; return true; } const ok = await page.waitForFunction((w) => { const t = document.body.innerText.toLowerCase(); try { if (document.querySelector(w)) return true; } catch (_) {} return t.includes(String(w).toLowerCase()); }, what, { timeout: 2500 }).then(() => true).catch(() => false); if (!ok) add({ kind: "no-feedback", screen: (await snap()).signature, detail: `${why || "Expected"}: "${what}" never appeared` }); return ok; },
    result() { afterResult = true; },
    // Is a control with this visible label on screen? (Branch on the game's state: whose turn it is, a tour step.)
    async sees(text) { return page.evaluate((t) => window.__ux.sees(t), text); },
    async look(label) { return look(label || "look"); },
    async wait(ms) { await page.waitForTimeout(ms); },
    eval: (fn, arg) => page.evaluate(fn, arg),
    async script(src) { return page.evaluate(src); },
    note: (text) => log.push({ note: text }),
  };
  let stalled = false, err = null;
  await look("start");
  // Learning curve (opts.attempts > 1): the same task again on the same device, the app reopened in between.
  const attempts = [];
  for (let a = 1; a <= (opts.attempts || 1); a++) {
    u.attempt = a;
    if (a > 1) { path_.length = 0; await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "load" }); await page.evaluate(() => window.__ux.settle(200, 4000)).catch(() => {}); await look(`again (attempt ${a})`); }
    const ta = Date.now(), k0 = taps, h0 = helpOpens, f0 = findings.length; let st = false, er = null;
    try {
      if (script) { for (const x of script) { if (x.tap) await u.tap(x.tap, { soft: true }); else if (x.type) await u.type(x.type, x.text, { soft: true, odd: false }); else if (x.choose) await u.choose(null, x.choose); } }
      else await task.run(u);
    } catch (e) { if (e.uxStall) st = true; else { er = e; add({ kind: "error", screen: (await snap().catch(() => ({ signature: "?" }))).signature, detail: "Task script: " + e.message.split("\n")[0] }); } }
    // A stall on a later attempt is the learning curve's finding, not the first-time task failing.
    if (a > 1) for (const f of findings.slice(f0)) if (f.kind === "stall") Object.assign(f, { kind: "repeat-stall", sev: "warn", message: KINDS["repeat-stall"][1], detail: `attempt ${a}: ${f.detail}` });
    attempts.push({ a, taps: taps - k0, seconds: Math.round((Date.now() - ta - (a === 1 ? 0 : 0)) / 100) / 10, help: helpOpens - h0, done: !st && !er });
    if (a === 1) { stalled = st; err = er; }
    if (st || er) break;
  }
  if (attempts.length >= 3 && attempts.every((x) => x.done)) {
    const f = attempts[0], l = attempts[attempts.length - 1];
    if (l.taps > f.taps) add({ kind: "not-easier", screen: task.id, detail: `taps by attempt: ${attempts.map((x) => x.taps).join(" → ")}` });
    if (l.help > 0) add({ kind: "still-needs-help", screen: task.id, detail: `help opened ${l.help}× on attempt ${l.a}` });
  }
  const seconds = Math.round((Date.now() - t0 - loadMs) / 100) / 10;
  if (errors.length) errors.slice(0, 5).forEach((e) => add({ kind: "error", screen: path_[path_.length - 1] || "?", detail: e.slice(0, 200) }));
  // Rage taps: 3 taps within 2 s at nearly the same spot, at least 2 of which changed nothing
  // (tapping again because nothing seemed to happen). Taps that each did something are just play.
  for (let i = 2; i < tapRecs.length; i++) { const w = tapRecs.slice(i - 2, i + 1), a = w[0], c = w[2]; if (c.t - a.t < 2000 && w.every((x) => Math.abs(x.x - a.x) < 20 && Math.abs(x.y - a.y) < 20) && w.filter((x) => !x.changed).length >= 2) { add({ kind: "rage-tap", screen: path_[path_.length - 1], detail: `3 taps in ${c.t - a.t} ms near (${a.x},${a.y}), ${w.filter((x) => !x.changed).length} of them did nothing` }); break; } }
  const B = task.budget || {}, C = persona.checks || {};
  const tapBudget = B.taps ? Math.ceil(B.taps * (C.tapsFactor || 1) * ((persona.behaviour || {}).chaos ? 1.6 : 1)) : null;
  const secBudget = B.seconds ? B.seconds * (C.secondsFactor || 1) * (persona.network === "slow" ? 3 : 1) : null;
  // Budgets and help count the first attempt (a newcomer's); later attempts are the learning curve.
  const T1 = attempts[0] ? attempts[0].taps : taps, S1 = attempts.length > 1 ? attempts[0].seconds : seconds, H1 = attempts[0] ? attempts[0].help : helpOpens;
  if (!stalled && !err && tapBudget && T1 > tapBudget) add({ kind: "budget", screen: task.id, detail: `${T1} taps (budget ${tapBudget})` });
  if (!stalled && !err && secBudget && S1 > secBudget) add({ kind: "budget", screen: task.id, detail: `${S1} s (budget ${secBudget} s)` });
  if (H1) add({ kind: "help-needed", screen: task.id, detail: `Help opened ${H1}× to finish "${task.goal || task.id}"` });
  const storage = await page.evaluate(() => { let n = 0; for (let k = 0; k < localStorage.length; k++) { const key = localStorage.key(k); n += key.length + (localStorage.getItem(key) || "").length; } return n; }).catch(() => 0);
  const vid = video ? await page.video()?.path().catch(() => null) : null;
  await context.close();
  const first = attempts[0] || { taps, seconds };
  if (INT && interrupted) interrupted.done = !stalled && !err;
  return { id: tag, persona: persona.id, task: task.id, variant: variant || "", seed, attempts, interrupt: INT ? (interrupted || { kind: INT.kind, at: INT.at, done: !stalled && !err, notReached: true }) : null, metrics: { taps: first.taps, seconds: attempts.length > 1 ? first.seconds : seconds, loadMs, helpOpens, done: !stalled && !err, storage, ease: steps.length ? Math.round(steps.reduce((a, s) => a + s.ease, 0) / steps.length) : 100, tapBudget, secBudget }, findings, steps, log, video: vid ? path.relative(outDir, vid) : null };
}

// Share of pixels that differ between two PNGs (compared in a blank page).
async function pixelDiff(browser, a, b) {
  const p = await browser.newPage();
  try {
    const d = await p.evaluate(async ([x, y]) => {
      const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
      const [A, B] = await Promise.all([load(x), load(y)]);
      if (A.width !== B.width || A.height !== B.height) return 1;
      const c = document.createElement("canvas"); c.width = A.width; c.height = A.height; const g = c.getContext("2d");
      g.drawImage(A, 0, 0); const da = g.getImageData(0, 0, c.width, c.height).data; g.drawImage(B, 0, 0); const db = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0; for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 48) n++;
      return n / (da.length / 4);
    }, ["data:image/png;base64," + fs.readFileSync(a).toString("base64"), "data:image/png;base64," + fs.readFileSync(b).toString("base64")]);
    return d;
  } catch (_) { return 0; } finally { await p.close(); }
}

// Undo: make a mistake, then look for a way to undo it.
async function undoChecks({ browser, url, adapter, seed, outDir }) {
  const ux = adapter.ux || {};
  const res = [];
  for (const m of ux.undo || []) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", serviceWorkers: "block" });
    const page = await context.newPage();
    if (adapter.blockRoutes) for (const pat of adapter.blockRoutes) await page.route(pat, (rt) => rt.abort());
    await page.addInitScript(seedScript(seed));
    if (adapter.initScript && !(adapter.ux || {}).firstLaunch) await page.addInitScript(adapter.initScript(adapter.modes[0]));
    if (ux.level) { const s = ux.level("new"); if (s) await page.addInitScript(s); }
    if (ux.initScript) await page.addInitScript(ux.initScript);
    await page.addInitScript(OBSERVE);
    await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "load" });
    await page.evaluate(() => window.__ux.settle(200, 4000));
    const u = { page, async sees(t) { return page.evaluate((x) => window.__ux.sees(x), t); }, async tap(t) { const b = await page.evaluate((x) => window.__ux.find(x), t); if (b) { await page.mouse.click(b.x, b.y); await page.evaluate(() => window.__ux.settle(160, 2500)); } return !!b; }, eval: (f, a) => page.evaluate(f, a), async wait(ms) { await page.waitForTimeout(ms); } };
    let ok = false;
    try { await m.mistake(u); ok = await page.evaluate((labels) => { const t = document.body.innerText.toLowerCase(); return labels.some((l) => t.includes(l.toLowerCase())); }, [].concat(m.undo || ["undo"])); } catch (_) {}
    const file = path.join(outDir, "shots", `undo-${m.id}.png`); await page.screenshot({ path: file }).catch(() => {});
    res.push({ id: m.id, what: m.what || m.id, ok, shot: path.relative(outDir, file) });
    await context.close();
  }
  return res;
}

// App update: deploy a "new version" mid-session and see whether the player is told.
// The new version is served by the static server (`override`), not a browser route: Chromium's
// service-worker update check bypasses page/context routes, so a routed "new version" was never
// seen and every app reported no-update-prompt (1.3.1).
async function updateCheck({ browser, url, override, adapter, outDir }) {
  const up = (adapter.ux || {}).update;
  if (!up || browser.browserType().name() !== "chromium") return null;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "allow" });
  const page = await context.newPage();
  if (adapter.blockRoutes) for (const pat of adapter.blockRoutes) await page.route(pat, (rt) => rt.abort());
  if (adapter.initScript && !(adapter.ux || {}).firstLaunch) await page.addInitScript(adapter.initScript(adapter.modes[0]));
  if (override) override(up.sw, null);
  await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "load" });
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 8000 }).catch(() => {});
  const stamp = "\n// play-bots: new version " + Date.now();
  if (override) override(up.sw, (body) => body + stamp);
  await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); if (r) await r.update(); }).catch(() => {});
  const seen = await page.waitForSelector(up.prompt, { timeout: 10000, state: "visible" }).then(() => true).catch(() => false);
  const file = path.join(outDir, "shots", "update-check.png"); await page.screenshot({ path: file }).catch(() => {});
  if (override) override(up.sw, null);
  await context.close();
  return { ok: seen, shot: path.relative(outDir, file) };
}

// Delta-debugging: the shortest tap list that still shows a finding of this kind on this screen.
async function shrink({ browser, url, adapter, persona, task, seed, outDir, log, want }) {
  const acts = log.filter((a) => a.tap || a.type || a.choose);
  const shows = async (list) => { const r = await playTask({ browser, url, adapter, persona, task, seed, outDir: path.join(outDir, "shrink"), opts: {}, script: list }); return r.findings.some((f) => f.kind === want.kind && f.screen === want.screen); };
  let cur = acts, n = 2;
  while (cur.length >= 2) {
    const size = Math.ceil(cur.length / n); let reduced = false;
    for (let i = 0; i < cur.length; i += size) { const cand = cur.slice(0, i).concat(cur.slice(i + size)); if (cand.length && await shows(cand)) { cur = cand; n = Math.max(n - 1, 2); reduced = true; break; } }
    if (!reduced) { if (n >= cur.length) break; n = Math.min(cur.length, n * 2); }
  }
  return cur;
}

async function main(argv = process.argv.slice(2), o = {}) {
  const sub = argv[0] && !argv[0].startsWith("--") ? argv[0] : null;
  if (sub === "drive") return require("./ux-drive").main(argv.slice(1), o);
  if (sub === "help" || has(argv, "--help")) { console.log(fs.readFileSync(__filename, "utf8").split("*/")[0].replace(/^\/\*\s*/, "")); return 0; }
  const root = project.findRoot(opt(argv, "--root") || o.root || process.cwd());
  if (sub === "install-stuck") return installStuck(root);
  if (sub === "compare") return compare(argv[1], argv[2]);
  const adapter = project.loadAdapter(root, opt(argv, "--game"));
  const ux = adapter.ux;
  if (!ux || !ux.tasks || !ux.tasks.length) { console.error(`The ${adapter._game} adapter has no ux.tasks yet. Add a ux block (see node_modules/play-bots/README.md, "UX bots").`); return 2; }
  const outDir = path.resolve(root, opt(argv, "--out") || path.join("bots", "reports", "ux"));
  const say = has(argv, "--quiet") ? () => {} : (s) => console.log(s);
  const { server, url, override } = await serve(project.appRoot(root, adapter));
  const browser = await launchEngine(opt(argv, "--browser", "chromium"));
  const seed = parseInt(opt(argv, "--seed", "4242"), 10);
  let axeSrc = null; if (!has(argv, "--no-axe")) { try { axeSrc = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8"); } catch (_) { say("(axe-core not installed — accessibility checks skipped; npm i axe-core)"); } }
  try {
    if (sub === "stuck") return await stuckReplay({ browser, url, adapter, file: argv[1], outDir, axeSrc });
    if (sub === "replay") {
      const prev = JSON.parse(fs.readFileSync(path.join(outDir, "results.json"), "utf8"));
      const run = prev.runs.find((x) => x.id === argv[1]);
      if (!run) { console.error("No run " + argv[1] + ". Runs: " + prev.runs.map((x) => x.id).join(", ")); return 2; }
      const persona = PERSONAS.byId[run.persona], task = ux.tasks.find((t) => t.id === run.task);
      const rdir = path.join(outDir, "replay");
      const r = await playTask({ browser, url, adapter, persona, task, seed: run.seed, outDir: rdir, variant: run.variant, video: has(argv, "--video"), opts: {}, axeSrc });
      say(`Replayed ${run.id}: ${r.findings.length} finding(s). Shots in ${path.relative(process.cwd(), rdir)}${r.video ? ", video " + path.join(rdir, r.video) : ""}`);
      if (has(argv, "--shrink")) { const want = r.findings.find((f) => f.sev === "fail") || r.findings[0]; if (!want) { say("Nothing to shrink."); return 0; } const min = await shrink({ browser, url, adapter, persona, task, seed: run.seed, outDir: rdir, log: r.log, want }); say(`Shortest tap list that still shows "${want.kind}" on ${want.screen}:\n` + min.map((a, i) => `  ${i + 1}. ${a.tap ? "tap " + JSON.stringify(a.tap) : a.type ? `type ${JSON.stringify(a.text)} into ${JSON.stringify(a.type)}` : "choose " + a.choose}`).join("\n")); fs.writeFileSync(path.join(rdir, "shrunk.json"), JSON.stringify({ want, steps: min }, null, 1)); }
      return 0;
    }
    const personas = PERSONAS.pick(opt(argv, "--personas"));
    const taskIds = opt(argv, "--tasks"); const tasks = taskIds ? ux.tasks.filter((t) => taskIds.split(",").includes(t.id)) : ux.tasks;
    const variants = (opt(argv, "--variant") || "").split(",").filter(Boolean);
    fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
    const baselineDir = path.join(project.botsDir(root), "reports", "ux-baseline");
    const runs = [];
    for (const v of variants.length ? variants : [""]) for (const p of personas) for (const t of tasks) {
      const r = await playTask({ browser, url, adapter, persona: p, task: t, seed: seed + runs.length, outDir, variant: v, video: has(argv, "--video"), opts: { updateBaseline: has(argv, "--update-baseline"), attempts: !v && p.id === LEARNER && !has(argv, "--no-learn") ? 3 : 1 }, baselineDir: v ? null : baselineDir, axeSrc: p.id === "newbie" || p.id === "screen-reader" ? axeSrc : null });
      runs.push(r);
      say(`${r.metrics.done ? "✓" : "✗"} ${p.label} · ${t.goal || t.id}${v ? " [" + v + "]" : ""}: ${r.metrics.taps} taps, ${r.metrics.seconds}s, ease ${r.metrics.ease}, ${r.findings.filter((f) => f.sev === "fail").length} fail / ${r.findings.filter((f) => f.sev === "warn").length} warn`);
    }
    // Interruptions part-way through the first tasks (a parent playing with a child): then carry on.
    const interrupts = [], interFindings = [];
    if (!has(argv, "--no-interrupt")) for (const t of tasks.slice(0, ux.interruptTasks || 2)) for (const kind of INTERRUPTS) {
      // Half-way through what the task takes a newcomer (from the newbie's run), else half its budget.
      const ref = runs.find((x) => x.task === t.id && x.persona === LEARNER && x.metrics.done);
      const at = Math.floor((ref ? ref.metrics.taps : (t.budget && t.budget.taps) || 6) / 2);
      const r = await playTask({ browser, url, adapter, persona: PERSONAS.byId["parent-child"], task: t, seed, outDir: path.join(outDir, "interrupt"), opts: { interrupt: { kind, at } } });
      const x = r.interrupt || { kind, at };
      const shot = x.shot ? path.join("interrupt", x.shot) : null;
      interrupts.push({ task: t.id, kind, at: x.at, before: x.before || "", after: x.after || "", primary: x.primary || null, lost: !!x.lost, lostWork: !!x.lostWork, done: !!x.done, notReached: !!x.notReached, shot });
      for (const f of r.findings.filter((f) => ["lost-place", "lost-work", "error"].includes(f.kind))) interFindings.push({ ...f, persona: "parent-child", shot: f.shot ? path.join("interrupt", f.shot) : null, detail: `${kind} at tap ${x.at} of "${t.id}": ${f.detail}` });
      if (!x.done && !x.notReached && !r.findings.some((f) => f.kind === "lost-place")) interFindings.push({ kind: "not-recovered", sev: "warn", message: KINDS["not-recovered"][1], screen: x.after || t.id, persona: "parent-child", task: t.id, detail: `${kind} at tap ${x.at} of "${t.id}"`, shot });
    }
    const undo = await undoChecks({ browser, url, adapter, seed, outDir });
    const update = has(argv, "--no-update-check") ? null : await updateCheck({ browser, url, override, adapter, outDir }).catch(() => null);
    const extra = interFindings.slice();
    undo.filter((x) => !x.ok).forEach((x) => extra.push({ kind: "no-undo", sev: "warn", message: KINDS["no-undo"][1], screen: x.id, detail: x.what, persona: "newbie", task: "undo", shot: x.shot }));
    if (update && !update.ok) extra.push({ kind: "no-update-prompt", sev: "warn", message: KINDS["no-update-prompt"][1], screen: "update", detail: `No "${ux.update.prompt}" within 10 s of a new version`, persona: "newbie", task: "update", shot: update.shot });
    for (let i = extra.length - 1; i >= 0; i--) if ((ux.accept || []).some((a) => (a.kind || a) === extra[i].kind && (!a.screen || new RegExp(a.screen, "i").test(extra[i].screen || "")))) extra.splice(i, 1);
    const visited = new Set(runs.flatMap((r) => r.steps.map((s) => s.screen)));
    (ux.screens || []).filter((s) => ![...visited].some((v) => v.toLowerCase().includes(s.toLowerCase()))).forEach((s) => extra.push({ kind: "unvisited", sev: "note", message: KINDS.unvisited[1], screen: s, detail: "Add a task that goes there", persona: "", task: "" }));
    // The AI stranger's sessions (play-bots ux drive), merged in.
    const aiDir = path.join(project.botsDir(root), "reports", "ux-ai");
    const ai = fs.existsSync(aiDir) ? fs.readdirSync(aiDir).filter((f) => f.endsWith(".json")).map((f) => { try { return JSON.parse(fs.readFileSync(path.join(aiDir, f), "utf8")); } catch (_) { return null; } }).filter(Boolean) : [];
    const results = { at: new Date().toISOString(), game: adapter.name || adapter._game, browser: opt(argv, "--browser", "chromium"), personas: personas.map((p) => ({ id: p.id, label: p.label })), tasks: tasks.map((t) => ({ id: t.id, goal: t.goal, budget: t.budget })), variants, runs, interrupts, undo, update, extra, ai };
    const report = require("./ux-report");
    // History (committed, read by play-bots trends): bots/history/ux.json — moved from bots/reports/ux-history.json (1.7.0).
    const hfile = path.join(project.botsDir(root), "history", "ux.json"), oldH = path.join(project.botsDir(root), "reports", "ux-history.json");
    if (!fs.existsSync(hfile) && fs.existsSync(oldH)) { fs.mkdirSync(path.dirname(hfile), { recursive: true }); fs.copyFileSync(oldH, hfile); }
    const summary = report.write(outDir, results, taskIds || variants.length ? path.join(outDir, "history-partial.json") : hfile);
    if (summary.worse && summary.worse.length) say(require("./trends").say(summary.worse));
    say(`\nEase ${summary.ease}/100 · ${summary.fails} fail · ${summary.warns} warn · ${summary.budgetBroken} budget(s) broken${variants.length > 1 ? " · A/B winner: " + summary.winner : ""}\nReport: ${path.relative(process.cwd(), path.join(outDir, "index.html"))}`);
    return summary.fails ? 1 : 0;
  } finally { await browser.close(); server.close(); }
}

// Check a screen captured by the "I'm stuck" button.
async function stuckReplay({ browser, url, adapter, file, outDir, axeSrc }) {
  if (!file || !fs.existsSync(file)) { console.error("play-bots ux stuck <capture.json>"); return 2; }
  const cap = JSON.parse(fs.readFileSync(file, "utf8"));
  const ux = adapter.ux || {};
  const persona = PERSONAS.byId.newbie;
  const context = await browser.newContext({ viewport: cap.viewport || persona.viewport, reducedMotion: "reduce", serviceWorkers: "block" });
  const page = await context.newPage();
  if (adapter.blockRoutes) for (const pat of adapter.blockRoutes) await page.route(pat, (rt) => rt.abort());
  await page.addInitScript((s) => { if (sessionStorage.getItem("pb.restored")) return; sessionStorage.setItem("pb.restored", "1"); localStorage.clear(); for (const k in s) localStorage.setItem(k, s[k]); }, cap.storage || {});
  await page.addInitScript(OBSERVE);
  await page.goto(url + (adapter.entry || "/index.html") + (cap.hash || ""), { waitUntil: "load" });
  await page.evaluate(() => window.__ux.settle(200, 4000));
  if (cap.route && adapter.drive && adapter.drive.goRoute) await page.evaluate(`(${adapter.drive.goRoute})(${JSON.stringify(cap.route)})`).catch(() => {});
  await page.waitForTimeout(300);
  const cfg = { route: ux.route || (adapter.drive && adapter.drive.route) || null, nav: ux.nav, help: ux.help, explained: ux.explained, result: ux.result, dialog: ux.dialog, screen: ux.screen };
  const s = await page.evaluate((c) => window.__ux.snapshot(c), cfg);
  const fs_ = checkScreen(s, persona, ux, {});
  fs.mkdirSync(outDir, { recursive: true });
  const shot = path.join(outDir, "stuck-" + path.basename(file, ".json") + ".png"); await page.screenshot({ path: shot });
  console.log(`Stuck capture "${cap.note || "(no note)"}" — screen ${s.signature}\nLast actions: ${(cap.actions || []).slice(-8).map((a) => a.label).join(" → ")}\n` + (fs_.length ? fs_.map((f) => `  ⚑ ${f.kind}: ${f.detail}`).join("\n") : "  No automatic finding: give it to the AI stranger: play-bots ux drive new --from " + file) + `\nScreenshot: ${path.relative(process.cwd(), shot)}`);
  await context.close();
  return fs_.some((f) => f.sev === "fail") ? 1 : 0;
}

function installStuck(root) {
  const src = path.join(__dirname, "..", "templates", "stuck", "stuck-button.js");
  const dst = path.join(root, "bots", "stuck-button.js");
  fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst);
  console.log(`Copied the "I'm stuck" button to ${path.relative(process.cwd(), dst)}.\nLoad it only when asked for, by adding this line before </body> in your app's HTML:\n\n  <script>if(/[?&]stuck\\b/.test(location.search)||localStorage.getItem("playbots.stuck"))document.write('<script src="bots/stuck-button.js"><\\/script>')</script>\n\nThen open the app with ?stuck (or set localStorage playbots.stuck = 1). A small "I'm stuck" button appears; it saves a capture file you replay with:\n  npx play-bots ux stuck <file.json>        (automatic checks)\n  npx play-bots ux drive new --from <file.json>   (the AI stranger continues from there)`);
  return 0;
}

function compare(a, b) {
  if (!a || !b) { console.error("play-bots ux compare <reportDirA> <reportDirB>"); return 2; }
  const ra = JSON.parse(fs.readFileSync(path.join(a, "results.json"), "utf8")), rb = JSON.parse(fs.readFileSync(path.join(b, "results.json"), "utf8"));
  const agg = (r) => { const m = {}; for (const x of r.runs) { const k = x.persona + " · " + x.task; m[k] = x.metrics; } return m; };
  const A = agg(ra), B = agg(rb);
  console.log("persona · task".padEnd(44) + "taps A→B".padEnd(14) + "seconds A→B".padEnd(16) + "ease A→B");
  for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) { const x = A[k] || {}, y = B[k] || {}; console.log(k.padEnd(44) + `${x.taps ?? "–"}→${y.taps ?? "–"}`.padEnd(14) + `${x.seconds ?? "–"}→${y.seconds ?? "–"}`.padEnd(16) + `${x.ease ?? "–"}→${y.ease ?? "–"}`); }
  return 0;
}

module.exports = { main, playTask, updateCheck };
