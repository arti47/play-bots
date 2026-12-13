/* bots/core/runner.js — runs one play mode with seated bots and collects findings.
   Game-neutral: the adapter supplies the screen map, the session script, the rules
   referee and the game's invariants; the core supplies seats, styles, seeded dice,
   the act() wrapper (timing, stall detection, checks after every action) and findings.

   Devices: by default the whole table shares one device (pass-and-play). When the adapter's
   network(mode) says so, every seat gets its own device — a browser tab with its own storage —
   and the tabs share a stand-in Firebase (core/fakefire). ctx.on(bot) gives a view of the
   context on that bot's device (its page, screen, rng and memory); flows run through it.

   Finding types:
     error        — a JS error or console error on the page
     stall        — a bot could not do what the game asked for (control missing/disabled, no progress)
     rules        — the referee re-worked a result and the app disagreed
     invariant    — something that must always hold did not (HP above max, a lost entry…)
     consistency  — two views of the same thing disagree (fight card vs hero chip, one phone vs another…)
     sync         — the shared database refused a read or write (the app broke its own security rules)
     note         — not a failure: something worth a look (logged for the report) */
const path = require("path");
const fs = require("fs");
const { launch, seedScript } = require("./env");
const { Screen } = require("./screen");
const { rng } = require("./rng");
const { STYLES, assignStyles, chooseIntent } = require("./styles");
const fakefire = require("./fakefire");

const FAIL_TYPES = new Set(["error", "stall", "rules", "invariant", "consistency", "sync"]);

// A page set up the way the adapter wants it: blocked routes, seeded dice, device storage,
// and page errors collected. (Also used by drive.js, the AI player's driver.)
async function preparePage(browser, adapter, mode, seed, extraInit, { block = true, mutant = null, pageOpts = {} } = {}) {
  const page = await browser.newPage({ viewport: adapter.viewport || { width: 390, height: 844 }, serviceWorkers: "block", reducedMotion: "reduce", ...pageOpts });
  if (block && adapter.blockRoutes) for (const pat of adapter.blockRoutes) await page.route(pat, (rt) => rt.abort());
  // A mutation run: serve one app file with a planted bug (the file on disk is never touched).
  if (mutant) await page.route("**/" + mutant.file.replace(/^\.?\//, ""), async (rt) => {
    const resp = await rt.fetch();
    const body = await resp.text();
    if (body.includes(mutant.find)) mutant.applied = (mutant.applied || 0) + 1;
    await rt.fulfill({ response: resp, body: body.split(mutant.find).join(mutant.replace) });
  });
  await page.addInitScript(seedScript(seed));
  if (extraInit) await page.addInitScript(extraInit);
  if (adapter.initScript) await page.addInitScript(adapter.initScript(mode));
  const pageErrors = [];
  page.on("pageerror", (e) => { const at = String(e.stack || "").split("\n").find((l) => /\/src\/|\.js:/.test(l)); pageErrors.push(e.message + (at ? "  @" + at.trim().replace(/^at /, " ").replace(/https?:\/\/[^/]+/, "") : "")); });
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() === "error" && !/Failed to load resource/.test(t)) pageErrors.push("console: " + t);
    // The stand-in SDK warns like the real one when the rules refuse something (also reported via the hub).
    if (m.type() === "warning" && /^fakefire:/.test(t)) pageErrors.push("console: " + t);
  });
  return { page, pageErrors };
}

// The context an adapter plays through: seated bots with styles, act()/need()/find()/check().
function makeContext({ devices, adapter, mode, seed, opts, outDir, hub }) {
  const r = rng(seed);
  const t0 = Date.now();
  const findings = [], timeline = [];
  const seen = new Map();
  let step = 0, shotN = 0, denialsSeen = 0;
  const shotDir = path.join(outDir, "shots"); fs.mkdirSync(shotDir, { recursive: true });
  devices.forEach((d) => { d.screen = new Screen(d.page, adapter.screenMap || {}); });
  const seats = adapter.seats(mode);                       // [{ role: "player"|"gm", seat, device? }]
  const playerStyles = assignStyles(seats.filter((s) => s.role === "player").length, r);
  let pi = 0;
  const bots = seats.map((s, i) => ({ ...s, id: i, name: s.role === "gm" ? "GM" : `P${s.seat}`, style: s.role === "gm" ? "gm" : playerStyles[pi++], mem: {}, rng: rng((seed ^ (0x9E3779B1 * (i + 1))) >>> 0) }));
  bots.forEach((b) => { b.device = devices[Math.min(devices.length - 1, b.device || 0)]; });
  const shared = { stats: {} };
  devices.forEach((d, i) => { d.mem = i === 0 ? shared : Object.create(shared); });

  const coverage = {};   // rule id → how often its check ran (ctx.verify)
  const ring = [], keep = new Set();
  let traceN = 0;
  const trace = async (view, label) => {
    const f = path.join(shotDir, `${mode}-t${String(++traceN).padStart(4, "0")}.png`);   // (actions on several phones may share a step)
    if (!(await view.screen.shot(f))) return;
    ring.push({ shot: path.relative(outDir, f), label: `${step}. ${devices.length > 1 ? view.device.name + ": " : ""}${label}` });
    if (ring.length > (opts.traceLength || 8)) { const old = ring.shift(); if (!keep.has(old.shot)) fs.rmSync(path.join(outDir, old.shot), { force: true }); }
  };
  const findShared = async (view, type, message, detail, bot, rule) => {
    const key = type + "|" + message;
    if (seen.has(key)) { seen.get(key).count++; return; }
    let shot = null;
    if (FAIL_TYPES.has(type) && shotN < 40) { shotN++; const f = path.join(shotDir, `${mode}-${shotN}.png`); shot = (await view.screen.shot(f)) ? path.relative(outDir, f) : null; }
    const f = { type, message, detail: detail || "", bot: bot ? `${bot.name} (${bot.style})` : "", device: devices.length > 1 ? view.device.name : "", step, count: 1, shot, ...(rule ? { rule } : {}), ...(opts.trace && (ring.length || shot) ? { trail: ring.slice().concat(shot ? [{ shot, label: "at the finding" }] : []) } : {}) };
    if (f.trail) f.trail.forEach((x) => keep.add(x.shot));
    seen.set(key, f); findings.push(f);
    timeline.push({ t: Date.now() - t0, step, bot: bot ? bot.name : "—", text: `⚑ ${type}: ${message}`, flag: type });
  };

  // A view of the context on one device (optionally for one bot: its rng).
  function view(dev, bot) {
    const v = {
      page: dev.page, screen: dev.screen, device: dev, devices, mem: dev.mem, rng: (bot && devices.length > 1 ? bot.rng : r),
      mode, seed, bots, opts, adapter, STYLES, hub, networked: devices.length > 1,
      style: (b) => STYLES[b.style] || null,
      intent: (b, available) => chooseIntent(b.style, available, v.rng),
      stepNo: () => step,
      on: (b) => (b && b.device ? view(b.device, b) : v),
      log(b, text, extra) { timeline.push({ t: Date.now() - t0, step, bot: b ? b.name : "—", dev: devices.length > 1 ? dev.name : undefined, text, ...(extra || {}) }); },
      find: (type, message, detail, b) => findShared(v, type, message, detail, b),
      // A referee check ran for rule `ruleId` (an id in adapter.rules): count it, report what it found.
      async verify(b, ruleId, list) {
        coverage[ruleId] = (coverage[ruleId] || 0) + 1;
        for (const f of list || []) await findShared(v, f.type || "rules", f.message, f.detail, b, ruleId);
        return !(list && list.length);
      },
      // One bot action: run it on that bot's device, catch throws, then run the after-action checks.
      async act(b, label, fn) {
        if (b && b.device && b.device !== dev) return view(b.device, b).act(b, label, fn);
        step++;
        v.log(b, label);
        let res;
        const w0 = hub ? hub.stats.writes : 0;
        try { res = await fn(v); }
        catch (e) { await v.find("stall", `${label}: ${e.message.split("\n")[0]}`, e.stack ? e.stack.split("\n").slice(0, 3).join(" ") : "", b); res = false; }
        // A step-by-step trail of pictures (opts.trace): the last few screens before each finding.
        if (opts.trace) await trace(v, label);
        // Chaos: now and then a phone drops off the network for a few actions (its writes queue up).
        if (opts.chaosOffline && hub && devices.length > 1) {
          for (const d of devices) if (d.offUntil && step >= d.offUntil) { d.offUntil = 0; await fakefire.setOnline(d.page, true).catch(() => {}); v.log(null, `chaos: ${d.name} back online`); }
          // (only once play has begun — joining needs the network)
          if (dev.mem.session && r.chance(0.06)) { const d = r.pick(devices.filter((x) => !x.offUntil)); if (d) { d.offUntil = step + r.int(2, 5); await fakefire.setOnline(d.page, false).catch(() => {}); v.log(null, `chaos: ${d.name} drops off the network`); } }
        }
        // opts.reloadAt: reload this device after that step — a new version arriving mid-game (play-bots health).
        if (opts.reloadAt && step === opts.reloadAt && opts.onReload) await opts.onReload(v, label);
        // A storm of writes for one action: devices are echoing each other's changes.
        if (hub && hub.stats.writes - w0 > (opts.writeStorm || 250)) await v.find("sync", `${hub.stats.writes - w0} database writes for one action — the devices may be echoing each other's changes`, Object.entries(hub.byPath).sort((a, z) => z[1] - a[1]).slice(0, 3).map(([k, n]) => `${k} ×${n}`).join(" · "), b);
        await v.check(b, label);
        return res;
      },
      // Tap something the game needs; a missing/disabled control is a stall.
      async need(b, name, o, why) {
        const r2 = await v.screen.tap(name, o);
        if (!r2.ok) await v.find("stall", `${why || "Needed"} "${name}"${o && o.where ? " " + JSON.stringify(o.where) : ""} — ${r2.why}`, "", b);
        return r2.ok;
      },
      async check(b, label) {
        for (const d of devices) while (d.pageErrors.length) await view(d).find("error", d.pageErrors.shift(), `after: ${label}`, b);
        if (hub) while (denialsSeen < hub.denials.length) {
          const x = hub.denials[denialsSeen++];
          const who = devices.find((d) => d.uid === x.uid);
          await v.find("sync", `The shared database refused a ${x.kind === "read" ? "read (listener)" : x.op} at ${x.path.replace(/\/(-[\w-]{19}|camp_\w+|[0-9a-z]{8,})(?=\/|$)/g, "/…")}`, `${x.error} · device ${who ? who.name : x.uid} · ${x.path} (after: ${label})`, b);
        }
        if (adapter.invariants) {
          let out = [];
          try { out = await adapter.invariants(v); } catch (e) { out = [{ type: "note", message: "invariant check failed to run: " + e.message }]; }
          for (const x of out) await v.find(x.type || "invariant", x.message, x.detail ? `${x.detail} (after: ${label})` : `after: ${label}`, b);
        }
      },
      // Networked runs: wait until every device has sent and received everything.
      async settle(timeout) {
        if (!hub) return true;
        for (const d of devices) if (d.offUntil) { d.offUntil = 0; await fakefire.setOnline(d.page, true).catch(() => {}); }
        const ok = await fakefire.settle(hub, devices.map((d) => d.page), { timeout, quietMs: opts.quietMs || 900 });
        if (!ok) await v.find("note", "The devices did not settle (writes or deliveries still in flight after the wait)");
        return ok;
      },
      setOnline: (on) => (hub ? fakefire.setOnline(dev.page, on) : null),
    };
    return v;
  }
  const ctx = view(devices[0]);
  // At the end: drop trail pictures no finding kept.
  const dropTrail = () => { for (const x of ring) if (!keep.has(x.shot)) fs.rmSync(path.join(outDir, x.shot), { force: true }); };
  return { ctx, findings, timeline, t0, stepCount: () => step, coverage, dropTrail };
}

async function runMode({ adapter, mode, seed, opts, baseUrl, browser, outDir, root = process.cwd(), mutant = null }) {
  const net = adapter.network ? adapter.network(mode) : null;
  let hub = null;
  // rulesFile is relative to the project root; a backend other than Firebase brings its own stand-in (net.backend).
  // opts.chaos (run --chaos): long hold-ups now and then, phones whose clocks are off, phones dropping
  // off the network between actions, and at the end a stranger probing the security rules.
  // opts.chaos: true (all) or a list of "spikes", "clocks", "offline", "stranger".
  const chaos = !!(opts.chaos && net);
  const C = (k) => chaos && (opts.chaos === true || String(opts.chaos).split(",").includes(k));
  if (net) hub = fakefire.createHub({ rulesFile: net.rulesFile ? path.resolve(root, net.rulesFile) : null, latency: opts.latency || net.latency || [30, 90], seed, spikes: C("spikes") ? { p: 0.04, ms: [800, 3000] } : null });
  const names = net ? net.devices : ["device"];
  const devices = [];
  for (let i = 0; i < names.length; i++) {
    const skew = C("clocks") ? [0, 95000, -47000, 3600000, -600000][i % 5] : 0;   // ms: on time, +1½ min, −47 s, +1 h, −10 min
    const clock = skew ? `(() => { const off = ${skew}; const D = Date; const now = D.now.bind(D); class PbDate extends D { constructor(...a) { if (a.length) super(...a); else super(now() + off); } static now() { return now() + off; } } window.Date = PbDate; })();` : "";
    const { page, pageErrors } = await preparePage(browser, adapter, mode, (seed + i * 1013) >>> 0, [opts.extraInit, clock].filter(Boolean).join("\n") || null, { block: !net, mutant });
    if (hub) await fakefire.install(page, hub, { sdk: net.sdk });
    devices.push({ name: names[i], page, pageErrors, skew });
  }
  const { ctx, findings, timeline, t0, stepCount, coverage, dropTrail } = makeContext({ devices, adapter, mode, seed, opts: C("offline") ? { ...opts, chaosOffline: true } : opts, outDir, hub });
  const { bots } = ctx;

  let crashed = null;
  try {
    for (const d of devices) await d.page.goto(baseUrl + (adapter.entry || "/index.html"), { waitUntil: hub ? "load" : "networkidle" });
    await ctx.page.waitForTimeout(300);
    if (hub) for (const d of devices) d.uid = await d.page.evaluate(() => (window.firebase && window.firebase.auth().currentUser || {}).uid || null).catch(() => null);
    await adapter.setup(ctx);
    for (let s = 0; s < opts.sessions; s++) {
      ctx.mem.session = s + 1;
      await adapter.playSession(ctx, s);
      // A hook between sessions (play-bots health: memory, storage, time per session; a reload onto a new version).
      if (opts.afterSession) await opts.afterSession(ctx, s);
    }
    if (adapter.finish) await adapter.finish(ctx);
  } catch (e) {
    crashed = e;
    await ctx.find("stall", "Run stopped: " + e.message.split("\n")[0], (e.stack || "").split("\n").slice(0, 4).join(" "));
  }
  if (chaos) {
    await ctx.settle(20000);
    // A stranger (signed in, not in the game) tries every place in the data; net.public lists places meant to be open.
    const pub = (net.public || []).map((x) => (x instanceof RegExp ? x : new RegExp(x)));
    if (C("stranger")) for (const x of fakefire.strangerProbe(hub, { skip: (p) => pub.some((re) => re.test(p)) })) await ctx.find("sync", `A stranger who isn't in the game can ${x.kind} ${x.path}`, `e.g. ${x.example} — tighten database.rules.json, or list it in network(mode).public if it is meant to be open`);
    stamp(ctx, devices);
  }
  await ctx.check(null, "end of run");
  const story = adapter.story ? await adapter.story(ctx).catch(() => []) : [];
  if (opts.beforeClose) await opts.beforeClose(ctx).catch(() => {});
  dropTrail();
  for (const d of devices) await d.page.close();
  if (hub) hub.close();
  const fails = findings.filter((f) => FAIL_TYPES.has(f.type));
  return {
    mode, seed, label: adapter.modeLabel ? adapter.modeLabel(mode) : mode,
    devices: devices.length > 1 ? devices.map((d) => d.name) : null,
    sync: hub ? { ...hub.stats, byPath: hub.byPath, latency: opts.latency || net.latency || [30, 90] } : null,
    bots: bots.map((b) => ({ name: b.name, role: b.role, style: b.style, hero: b.mem.heroName || "", made: b.mem.madeBy || "", device: devices.length > 1 ? b.device.name : "" })),
    findings, fails: fails.length, pass: !fails.length && !crashed, ms: Date.now() - t0, steps: stepCount(), timeline, story, stats: ctx.mem.stats || {}, coverage,
  };
}

// The clocks the phones ran on (chaos), for the report.
function stamp(ctx, devices) { ctx.mem.stats["phone clocks (s off)"] = devices.map((d) => Math.round(d.skew / 1000)).join(" · "); }

// Run several modes (one fresh set of pages each, up to `parallel` at once) and return results in mode order.
async function runAll({ adapter, modes, seedFor, opts, baseUrl, outDir, onMode, parallel = 1, root, mutant = null }) {
  const browser = await launch();
  const results = new Array(modes.length);
  let next = 0;
  const worker = async () => {
    while (next < modes.length) {
      const i = next++;
      const res = await runMode({ adapter, mode: modes[i], seed: seedFor(modes[i]), opts, baseUrl, browser, outDir, root, mutant });
      results[i] = res;
      if (onMode) onMode(res);
    }
  };
  try { await Promise.all(Array.from({ length: Math.max(1, Math.min(parallel, modes.length)) }, worker)); }
  finally { await browser.close(); }
  return results;
}

module.exports = { runMode, runAll, preparePage, makeContext, FAIL_TYPES };
