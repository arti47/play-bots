/* Self-test for the functionality checks (1.4.0): free exploration, health (saves, a new version
   mid-game, many sessions, speed + offline), chaos sync and the stranger probe, the server-answered
   one-off read, and failures → re-run (flaky / real) → saved regressions with step pictures. */
const fs = require("fs");
const os = require("os");
const path = require("path");

module.exports = async function functional({ ok, eq, quietly, DEMO }) {
  const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
  // A small project around a one-page app, with an adapter.
  const project = (html, adapter) => {
    const d = tmp("pb-fn-");
    fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: "fn", version: "0.0.1", private: true }));
    fs.writeFileSync(path.join(d, "index.html"), html);
    fs.mkdirSync(path.join(d, "bots/adapters/g"), { recursive: true });
    fs.writeFileSync(path.join(d, "bots/adapters/g/index.js"), "module.exports = " + adapter);
    return d;
  };
  const ADAPTER = `{ name: "Fn", modes: ["solo"], quick: { sessions: 1 }, full: { sessions: 1 }, seats: () => [{ role: "player", seat: 1 }], async setup() {}, async playSession(ctx) { await ctx.act(ctx.bots[0], "taps", async (c) => { await c.page.click("#go"); }); }, ux: { screens: ["Home", "Nowhere"] } }`;

  // ---- free exploration ----
  {
    const html = `<!doctype html><title>Home</title><main><h1>Home</h1><button id="go" onclick="shop()">Go</button><button>Nothing</button><button onclick="trap()">Trap</button></main>
      <script>function shop() { document.title = "Shop"; document.querySelector("main").innerHTML = '<h1>Shop</h1><button onclick="buy()">Buy</button><button onclick="location.reload()">Home</button>'; }
      function buy() { throw new Error("boom"); }
      function trap() { document.body.insertAdjacentHTML("beforeend", '<div role="dialog"><h2>Trap</h2><p>No way out.</p></div>'); }</script>`;
    const d = project(html, ADAPTER);
    const explore = require("../lib/explore");
    const code = await quietly(() => explore.main(["--root", d, "--walks", "3", "--taps", "40", "--seed", "11", "--quiet"]));
    const R = JSON.parse(fs.readFileSync(path.join(d, "bots/reports/explore/results.json"), "utf8"));
    const kinds = R.findings.map((f) => f.kind);
    ok("explore: a page error after a tap is found (fail)", kinds.includes("error") && code === 1, kinds.join(","));
    ok("explore: a dialog with no way out is a dead end", R.findings.some((f) => f.kind === "dead-end" && /Trap/.test(f.screen)), kinds.join(","));
    ok("explore: a button that never does anything is noted (dead tap)", R.findings.some((f) => f.kind === "dead-tap" && /Nothing/.test(f.detail)), kinds.join(","));
    ok("explore: the map has the screens and how many taps they took", R.screens.some((s) => s.screen === "Shop" && s.taps === 1), JSON.stringify(R.screens.map((s) => [s.screen, s.taps])));
    ok("explore: a listed screen no walk reached is reported", R.findings.some((f) => f.kind === "unreached" && f.screen === "Nowhere"));
    const reg = JSON.parse(fs.readFileSync(path.join(d, "bots/regressions.json"), "utf8"));
    ok("explore: a failing walk is saved as a regression", reg.explore.length >= 1 && reg.explore[0].seed && reg.explore[0].found.length);
    const again = await quietly(() => explore.main(["--root", d, "--regressions", "--quiet"]));
    ok("explore --regressions replays the saved walks (and finds the bug again)", again === 1);
    const { depths } = explore;
    const b = depths([{ start: "A", edges: [{ from: "A", to: "B", label: "x" }, { from: "B", to: "C", label: "y" }, { from: "A", to: "C", label: "z" }] }]);
    eq("explore: fewest taps over the map", [b.get("B").d, b.get("C").d, b.get("C").path], [1, 1, ["z"]]);
  }

  // ---- health ----
  {
    const health = require("../lib/health");
    eq("health: lost data = keys gone or big values cut", health.lost({ a: "x", b: "y".repeat(300), "pb.k": "1" }, { b: "y".repeat(100) }), ['"a" is gone (1 chars)', '"b" shrank from 300 to 100 chars']);
    const app = `<!doctype html><title>Keep</title><main><h1>Keep</h1><button id="go" onclick="localStorage.setItem('game', JSON.stringify({ n: (JSON.parse(localStorage.getItem('game') || '{}').n || 0) + 1, log: 'x'.repeat(500) }))">Go</button></main><script>if (localStorage.getItem('game') && JSON.parse(localStorage.getItem('game')).v !== 2) { const g = JSON.parse(localStorage.getItem('game')); g.v = 2; localStorage.setItem('game', JSON.stringify(g)); }</script>`;
    const d = project(app, ADAPTER.replace("ux:", `health: { updateAtStep: 1, check: "() => (localStorage.getItem('game') ? [] : ['no game'])" }, ux:`));
    await quietly(() => health.main(["save", "1.0.0", "--root", d, "--quiet"]));
    ok("health save: one session's saved data is kept as bots/saves/<version>.json", fs.existsSync(path.join(d, "bots/saves/1.0.0.json")) && JSON.parse(fs.readFileSync(path.join(d, "bots/saves/1.0.0.json"), "utf8")).storage.game);
    const good = await quietly(() => health.main(["--root", d, "--only", "saves,update,soak,speed", "--sessions", "6", "--quiet"]));
    const R = JSON.parse(fs.readFileSync(path.join(d, "bots/reports/health/results.json"), "utf8"));
    ok("health: an old save that opens and migrates cleanly passes", R.saves.rows.length === 1 && R.saves.rows[0].ok, JSON.stringify(R.saves.rows));
    ok("health: a new version mid-game (reload mid-session and between sessions) loses nothing", R.update.events.length === 2 && R.update.events.every((e) => e.ok), JSON.stringify(R.update.events));
    ok("health: many sessions are measured (time, memory, elements, saved data)", R.soak.samples.length === 6 && R.soak.samples.every((x) => x.heap > 0 && x.nodes > 0 && x.storage > 0));
    ok("health: speed is measured on a slow connection; no service worker is a note", R.speed.m.loadMs > 0 && R.speed.m.bytes > 0 && R.speed.sw === false);
    ok("health: a clean app passes, and history is kept (committed)", good === 0 && fs.existsSync(path.join(d, "bots/history/health.json")));
    // A version that wipes the save on load is caught.
    fs.writeFileSync(path.join(d, "index.html"), app.replace("<script>", "<script>localStorage.removeItem('game');"));
    const bad = await quietly(() => health.main(["--root", d, "--only", "saves", "--quiet"]));
    const R2 = JSON.parse(fs.readFileSync(path.join(d, "bots/reports/health/results.json"), "utf8"));
    ok("health: a version that drops an old save's data fails", bad === 1 && !R2.saves.rows[0].ok && /lost|no game/.test(R2.saves.rows[0].notes.join(" ")), JSON.stringify(R2.saves.rows[0].notes));
  }

  // ---- chaos sync ----
  {
    const ff = require("../core/fakefire");
    const T = require("../core/fakefire/tree");
    const hub = ff.createHub({ rules: { rules: { open: { ".read": true, ".write": "auth !== null" }, rooms: { $r: { ".read": "auth !== null && root.child('rooms/' + $r + '/members/' + auth.uid).exists()", ".write": "auth !== null && root.child('rooms/' + $r + '/members/' + auth.uid).exists()" } } } } });
    hub.tree = T.store({ open: { a: 1 }, rooms: { r1: { members: { u1: true }, log: { x: 1 } } } });
    const probe = ff.strangerProbe(hub);
    eq("chaos: a stranger may read and write only what the rules leave open", probe.map((x) => x.kind + " " + x.path).sort(), ["read /open", "write /open"]);
    eq("chaos: places meant to be public can be listed", ff.strangerProbe(hub, { skip: (p) => p.startsWith("/open") }), []);
    hub.close();
    // A one-off read is answered by the server even when this phone's copy is behind.
    const { serve, launch } = require("../core/env");
    const d = tmp("pb-once-");
    fs.writeFileSync(path.join(d, "index.html"), `<!doctype html><script src="https://www.gstatic.com/firebasejs/10.0.0/firebase-app-compat.js"></script><script>firebase.initializeApp({});</script>`);
    const { server, url } = await serve(d);
    const browser = await launch();
    const slow = ff.createHub({ latency: [10, 20], spikes: { p: 1, ms: [2500, 2500] } });
    const mk = async () => { const p = await browser.newPage(); await ff.install(p, slow); await p.goto(url + "/index.html"); await p.evaluate(() => firebase.auth().signInAnonymously()); return p; };
    const a = await mk(), b = await mk();
    await new Promise((r) => setTimeout(r, 2800));   // both connected (snapshots arrive late too)
    await a.evaluate(() => firebase.database().ref("codes/k").set("camp1"));
    await new Promise((r) => setTimeout(r, 300));
    const got = await b.evaluate(async () => (await firebase.database().ref("codes/k").once("value")).val());
    ok("fakefire: once() answers from the server, not a phone's copy that is still catching up", got === "camp1", String(got));
    // A phone whose clock is an hour fast stamps its not-yet-sent writes with server time (like the SDK's offset).
    const fast = await browser.newPage();
    await fast.addInitScript(`(() => { const D = Date, now = D.now.bind(D); class F extends D { constructor(...a) { if (a.length) super(...a); else super(now() + 3600000); } static now() { return now() + 3600000; } } window.Date = F; })();`);
    const quick = ff.createHub({ latency: [10, 20] });
    await ff.install(fast, quick); await fast.goto(url + "/index.html"); await fast.evaluate(() => firebase.auth().signInAnonymously());
    await new Promise((r) => setTimeout(r, 400));
    const stamped = await fast.evaluate(async () => { const ref = firebase.database().ref("t/x"); let v = null; ref.on("value", (s) => { v = s.val(); }); await new Promise((r) => setTimeout(r, 300)); ref.set(firebase.database.ServerValue.TIMESTAMP); return v; });   // the local, not-yet-acknowledged value
    ok("fakefire: a phone with a wrong clock stamps server time (its clock corrected by the server's offset)", Math.abs(stamped - Date.now()) < 5000, String(stamped - Date.now()));
    quick.close();
    // The test server compresses text like a real host.
    const gz = await new Promise((res) => require("http").get(url + "/index.html", { headers: { "accept-encoding": "gzip" } }, (r) => { r.resume(); res(r.headers["content-encoding"]); }));
    ok("serve: text is sent gzip-compressed when the browser asks (like real hosting)", gz === "gzip", String(gz));
    slow.close(); await browser.close(); server.close();
    // The demo plays clean through every chaos part (hold-ups, clocks off, a phone dropping offline, the stranger).
    const run = require("../lib/run");
    const res = await quietly(() => run.main(["--quick", "--quiet", "--chaos", "--modes", "p2-tabs", "--no-rerun", "--root", DEMO, "--out", path.join(os.tmpdir(), "pb-test-chaos")]));
    ok("chaos: the demo's phone-each mode plays clean with hold-ups, clocks off, offline phones and the stranger", res.results[0].pass, res.results[0].findings.map((f) => f.type + ": " + f.message).join(" · "));
    ok("chaos: the phones' clocks are in the report", /-?\d+ · -?\d+/.test(res.results[0].stats["phone clocks (s off)"] || ""));
  }

  // ---- failures: re-run (flaky / real), step pictures, saved regressions ----
  {
    const run = require("../lib/run");
    // A referee that is wrong every time → real; one that is wrong only on the first try → flaky.
    const d = tmp("pb-rr-");
    fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: "rr", private: true }));
    fs.copyFileSync(path.join(DEMO, "index.html"), path.join(d, "index.html"));
    fs.copyFileSync(path.join(DEMO, "database.rules.json"), path.join(d, "database.rules.json"));
    fs.mkdirSync(path.join(d, "bots/adapters/coin"), { recursive: true });
    const src = fs.readFileSync(path.join(DEMO, "bots/adapters/coin/index.js"), "utf8")
      .replace('return r.outcome === want ? [] :', 'if (process.env.PB_FLAKY && !global.__pbFlakyDone) { global.__pbFlakyDone = 1; return [{ type: "rules", message: "flaky" }]; } return !process.env.PB_FLAKY ? [{ type: "rules", message: "always wrong" }] : r.outcome === want ? [] :');
    fs.writeFileSync(path.join(d, "bots/adapters/coin/index.js"), src);
    const real = await quietly(() => run.main(["--quiet", "--modes", "solo", "--sessions", "1", "--root", d]));
    const r0 = real.results[0];
    ok("a failing mode is replayed with the same seed; failing again, it is real", !r0.pass && r0.confirmed);
    ok("the replay's findings come with step-by-step pictures", r0.findings.some((f) => f.trail && f.trail.length && fs.existsSync(path.join(d, "bots/reports/latest", f.trail[0].shot))));
    ok("the report shows the steps", /What happened, step by step/.test(fs.readFileSync(real.file, "utf8")));
    const reg = JSON.parse(fs.readFileSync(path.join(d, "bots/regressions.json"), "utf8"));
    ok("a real failure from fresh seeds is saved as a regression", reg.run.length === 1 && reg.run[0].mode === "solo" && reg.run[0].seed === r0.seed);
    const quick = await quietly(() => run.main(["--quick", "--quiet", "--no-rerun", "--root", d]));
    ok("a quick run replays the saved regressions too", quick.results.some((r) => r.regression === reg.run[0].id));
    process.env.PB_FLAKY = "1"; delete global.__pbFlakyDone;
    const fl = await quietly(() => run.main(["--quick", "--quiet", "--modes", "solo", "--root", d]));
    delete process.env.PB_FLAKY;
    ok("a failure that passes on replay is marked flaky and doesn't fail the run", fl.results[0].flaky && fl.results[0].pass, JSON.stringify([fl.results[0].flaky, fl.results[0].pass]));
    const gone = await quietly(() => run.main(["--forget", reg.run[0].id, "--root", d]));
    ok("run --forget removes a saved regression", JSON.parse(fs.readFileSync(path.join(d, "bots/regressions.json"), "utf8")).run.length === 0 && !gone.coverageFails);
  }
};
