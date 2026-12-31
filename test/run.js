#!/usr/bin/env node
/* play-bots self-test (npm test): the stand-in Firebase's data model and rules, the demo game
   played clean in every mode (incl. the v9+ modular SDK), planted bugs caught (a wrong referee → rules finding, a write the
   rules refuse → sync finding), init on a fresh project, and the AI player's driver. */
const fs = require("fs");
const os = require("os");
const path = require("path");
const T = require("../core/fakefire/tree");
const { makeRules } = require("../core/fakefire/rules");

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else fail++; console.log(`${cond ? "✓" : "✗"} ${name}${!cond && extra ? " — " + extra : ""}`); };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
const DEMO = path.join(__dirname, "..", "examples", "coin-quest");
const quietly = async (fn) => { const log = console.log; console.log = () => {}; try { return await fn(); } finally { console.log = log; } };

(async () => {
  // ---- data model ----
  eq("empty object and list are not stored", T.toVal(T.store({ a: {}, b: [], c: 1 })), { c: 1 });
  eq("dense integer keys come back as an array", T.toVal(T.store({ 0: "x", 1: "y" })), ["x", "y"]);
  eq("sparse integer keys stay an object", T.toVal(T.store({ 0: "x", 5: "y" })), { 0: "x", 5: "y" });
  let threw = ""; try { T.validate("Reference.set", { a: undefined }); } catch (e) { threw = e.message; }
  ok("undefined throws like the SDK", /undefined in property 'a'/.test(threw));
  threw = ""; try { T.validate("Reference.set", { "a.b": 1 }); } catch (e) { threw = e.message; }
  ok("a key with a dot throws like the SDK", /invalid key/.test(threw));
  eq("an update to null prunes empty parents", T.toVal(T.apply(T.store({ a: { b: { c: 1 } }, d: 2 }), { op: "update", path: "a", value: { "b/c": null } })), { d: 2 });

  // ---- rules ----
  const R = makeRules({ rules: { rooms: { $r: { ".read": "auth !== null", members: { $uid: { ".write": "auth !== null && auth.uid === $uid" } }, gm: { ".write": "root.child('rooms/' + $r + '/members/' + auth.uid + '/role').val() === 'gm'" } } } } });
  const tree = T.store({ rooms: { x: { members: { g: { role: "gm" }, p: { role: "player" } } } } });
  ok("rules: you may write your own member entry", R.canWrite(tree, tree, "rooms/x/members/p", { uid: "p" }));
  ok("rules: not someone else's", !R.canWrite(tree, tree, "rooms/x/members/g", { uid: "p" }));
  ok("rules: a GM-only node refuses a player", !R.canWrite(tree, tree, "rooms/x/gm/phase", { uid: "p" }));
  ok("rules: and lets the GM in", R.canWrite(tree, tree, "rooms/x/gm/phase", { uid: "g" }));
  ok("rules: no auth, no read", !R.canRead(tree, "rooms/x", null));
  const RQ = makeRules({ rules: { items: { ".read": "auth !== null && query.orderByChild === 'room' && root.child('rooms/' + query.equalTo + '/members/' + auth.uid).exists()" } } });
  ok("rules: a query-based read lets the matching query in", RQ.canRead(tree, "items", { uid: "p" }, { orderBy: "child", child: "room", equalTo: "x" }));
  ok("rules: and refuses a plain read or another room", !RQ.canRead(tree, "items", { uid: "p" }) && !RQ.canRead(tree, "items", { uid: "p" }, { orderBy: "child", child: "room", equalTo: "y" }));

  // ---- write order ----
  const { createHub } = require("../core/fakefire/hub");
  const ho = createHub({ rules: { ".read": true, ".write": true } });
  const early = ho.handleWrite({ cid: "c1", uid: "u", seq: 2, op: "set", path: "b", value: 2 });
  const late = ho.handleWrite({ cid: "c1", uid: "u", seq: 1, op: "set", path: "a", value: 1 });
  eq("a write that arrives early is held, then applied in order", [early.map((r) => r.seq), late.map((r) => r.seq)], [[], [1, 2]]);
  ho.close();
  const cli = fs.readFileSync(path.join(__dirname, "../core/fakefire/client.js"), "utf8");
  ok("a held write's promise waits for the response that applied it", /S\.inflight\.get\(r\.seq\)/.test(cli) && !/else w\.resolve\(\)/.test(cli));
  ok("a read waits for this device's earlier writes", /const earlier = Promise\.all\(S\.pending\.map[\s\S]{0,160}earlier\.then\(\(\) => post\("read"/.test(cli));

  // ---- the modular SDK stand-in ----
  const { modularKind, moduleFor } = require("../core/fakefire/modular");
  const V = "https://www.gstatic.com/firebasejs/10.12.2/";
  eq("modular files are told apart from compat scripts", ["firebase-app.js", "firebase-auth.js", "firebase-database.js", "firebase-storage.js", "firebase-app-compat.js", "firebase-database-compat.js"].map((f) => modularKind(V + f)), ["app", "auth", "database", "other", null, null]);
  const dbMod = moduleFor("database", "/*shim*/");
  ok("the database module exports what a modular app calls", ["getDatabase", "ref", "child", "get", "set", "update", "remove", "push", "onValue", "off", "query", "orderByChild", "equalTo", "limitToLast", "serverTimestamp", "onDisconnect", "runTransaction"].every((n) => new RegExp(`export (function ${n}\\b|const[^;]*\\b${n}\\b)`).test(dbMod)));
  ok("every modular module carries the guarded stand-in once", /if \(!window\.__fakefireSDK\) \{\n\/\*shim\*\/\n\}/.test(dbMod) && /window\.__fakefireSDK = firebase/.test(fs.readFileSync(path.join(__dirname, "../core/fakefire/client.js"), "utf8")));

  // ---- the demo game ----
  const run = require("../lib/run");
  const res = await quietly(() => run.main(["--quick", "--quiet", "--root", DEMO, "--out", path.join(os.tmpdir(), "pb-test-demo")]));
  for (const r of res.results) ok(`demo ${r.mode} plays clean (${r.steps} actions)`, r.pass, r.findings.map((f) => f.message).join(" · "));

  // ---- rules coverage ----
  const cov = require("../core/coverage");
  eq("an inventory needs ids, a rule, a known status and a why for manual/gap", cov.validate([{ id: "a", rule: "x", status: "checked" }, { id: "a", rule: "y", status: "gap" }, { id: "b", status: "maybe" }]),
    ['rule "a": the id is used twice', 'rule "a": a gap rule needs a "why"', 'rule "b": needs a "rule" (what the book says)', 'rule "b": status must be checked / manual / gap, not "maybe"']);
  const sum = cov.summarize([{ id: "r1", rule: "x", status: "checked" }, { id: "r2", rule: "y", status: "checked" }, { id: "r3", rule: "z", status: "gap", why: "later" }, { id: "r4", rule: "w", status: "manual", why: "GM" }], [{ mode: "m", coverage: { r1: 3, zz: 1 } }]);
  eq("coverage sorts rules into exercised / not exercised / manual / gap, and flags unknown checks", [sum.exercised, sum.idle, sum.manual, sum.gaps, sum.unknown], [1, ["r2"], ["r4"], ["r3"], ["zz"]]);
  ok("no inventory: coverage says it is unknown", /no rules inventory/.test(cov.terminal(cov.summarize(undefined, []))));
  ok("the demo run counts its checks (roll-under, d20-range)", res.cover.inventory && res.cover.exercised === 2 && res.cover.idle.length === 0 && res.cover.manual.length === 1, JSON.stringify(res.cover.hits));
  ok("the report shows the rules matrix", /Rules coverage/.test(fs.readFileSync(res.file, "utf8")) && fs.existsSync(path.join(path.dirname(res.file), "coverage.json")));
  const strict = await quietly(() => run.main(["--quick", "--quiet", "--strict-coverage", "--modes", "solo", "--root", DEMO, "--out", path.join(os.tmpdir(), "pb-test-strict")]));
  ok("--strict-coverage passes when every checked rule ran", !strict.coverageFails);

  // ---- planted bugs are caught ----
  const { runAll } = require("../core/runner");
  const { serve } = require("../core/env");
  const base = require(path.join(DEMO, "bots/adapters/coin"));
  const { server, url } = await serve(DEMO);
  const broke = await runAll({ adapter: { ...base, modes: ["solo"], quick: { sessions: 1, beats: 4 }, async playSession(ctx) { const p = ctx.bots[0]; for (let k = 0; k < 4; k++) await ctx.act(p, "rolls", async (c) => { await c.screen.tap("roll-go"); const r = await c.screen.read("roll-result"); await c.find("rules", `wrong referee says ${r.outcome === "success" ? "failure" : "success"}`); }); } }, modes: ["solo"], seedFor: () => 5, opts: { sessions: 1, beats: 4 }, baseUrl: url, outDir: path.join(os.tmpdir(), "pb-test-a"), root: DEMO });
  ok("a rules finding fails the run", !broke[0].pass && broke[0].findings.some((f) => f.type === "rules"));
  const rulesFile = path.join(os.tmpdir(), "pb-deny.rules.json");
  fs.writeFileSync(rulesFile, JSON.stringify({ rules: { log: { ".read": "auth !== null", ".write": false } } }));
  const denied = await runAll({ adapter: { ...base, network: (m) => ({ ...base.network(m), rulesFile }) }, modes: ["p2-tabs"], seedFor: () => 6, opts: { sessions: 1, beats: 2 }, baseUrl: url, outDir: path.join(os.tmpdir(), "pb-test-b"), root: DEMO });
  const deniedM = await runAll({ adapter: { ...base, network: (m) => ({ ...base.network(m), rulesFile }) }, modes: ["p2-tabs-modular"], seedFor: () => 6, opts: { sessions: 1, beats: 2 }, baseUrl: url, outDir: path.join(os.tmpdir(), "pb-test-b2"), root: DEMO });
  ok("the modular SDK: a refused write is reported as sync too", !deniedM[0].pass && deniedM[0].findings.some((f) => f.type === "sync" && /refused/.test(f.message)), deniedM[0].findings.map((f) => f.type + ": " + f.message).join(" · "));
  ok("a write the rules refuse is reported as sync", !denied[0].pass && denied[0].findings.some((f) => f.type === "sync" && /refused/.test(f.message)), denied[0].findings.map((f) => f.type + ": " + f.message).join(" · "));
  // ---- mutants: a planted bug is caught; one the run can't notice is missed; a stale one is flagged ----
  {
    const { playMutant } = require("../lib/mutate");
    const mut = (m) => quietly(() => playMutant({ adapter: base, m: { modes: ["solo"], file: "index.html", ...m }, url, outDir: path.join(os.tmpdir(), "pb-test-mut"), root: DEMO, parallel: 1 }));
    const caught = await mut({ id: "flip", rule: "roll-under", find: "ok = roll <= level", replace: "ok = roll > level" });
    ok("mutate: a planted rules bug is caught, by that rule's check", caught.status === "caught" && caught.onRule, caught.by);
    const missed = await mut({ id: "nothing", rule: "roll-under", find: "level = 10", replace: "level = 10 " });
    ok("mutate: a change no check notices is reported as missed", missed.status === "missed", missed.by);
    const stale = await mut({ id: "gone", find: "this text is not in the app", replace: "x" });
    ok("mutate: a mutant whose text is gone is reported as stale", stale.status === "stale", stale.by);
    ok("mutate: the file on disk is never changed", fs.readFileSync(path.join(DEMO, "index.html"), "utf8").includes("ok = roll <= level"));
  }

  // A data-bot-value reading on a non-field element is the reading, not the element's .value.
  {
    const { launch } = require("../core/env");
    const { Screen } = require("../core/screen");
    const browser = await launch();
    const page = await browser.newPage();
    await page.setContent('<button data-bot="pool" data-bot-value="4">4</button><input data-bot="name" data-bot-value="x" value="typed">');
    const sc = new Screen(page);
    const b = await sc.read("pool"), f = await sc.read("name");
    ok("Screen.read: data-bot-value on a button is the reading; a field keeps its live value", b && b.value === "4" && f && f.value === "typed", JSON.stringify([b && b.value, f && f.value]));
    await browser.close();
  }
  server.close();

  // ---- UX bots: the screen checks catch a dead end after a result, and pass a screen with a way on ----
  {
    const { launch } = require("../core/env");
    const OBSERVE = require("../core/ux/observe");
    const { checkScreen, ease } = require("../core/ux/checks");
    const P = require("../core/ux/personas");
    const browser = await launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const look = async (html) => { await page.setContent(`<script>${OBSERVE}</script>` + html); return checkScreen(await page.evaluate(() => window.__ux.snapshot({ result: ".res" })), P.byId.newbie, { jargon: [{ word: "bane", plain: "harder roll" }] }, { afterResult: true }).map((f) => f.kind); };
    const stuck = await look('<div role="dialog"><h2>Roll</h2><p class="res">Rolled 7 vs 12: success</p><button aria-label="Close">✕</button></div>');
    ok("ux: a result dialog with only ✕ is a dead end with no way forward", stuck.includes("dead-end") && stuck.includes("dialog-no-forward"), stuck.join(","));
    const fine = await look('<div role="dialog"><h2>Roll</h2><p class="res">Rolled 7 vs 12: success — you sneak past.</p><button style="background:#7a1f1f;color:#fff;padding:14px 24px;font-weight:700">Continue the story</button><button aria-label="Close">✕</button></div>');
    ok("ux: the same dialog with a Continue button passes", !fine.includes("dead-end") && !fine.includes("dialog-no-forward"), fine.join(","));
    const cov = await look('<main><button style="padding:14px 30px;background:#7a1f1f;color:#fff">Roll</button><div style="position:fixed;left:0;top:0;width:300px;height:200px;background:#fff" class="tour-bubble">Six attributes…</div></main>');
    ok("ux: a main action under a tour bubble is blocked", cov.includes("blocked"), cov.join(","));
    const jar = await look('<main><p>Roll with a bane.</p><button style="padding:14px 24px">Roll</button></main>');
    ok("ux: an unexplained game word is jargon", jar.includes("jargon"), jar.join(","));
    const many = await look("<main>" + Array.from({ length: 9 }, (_, i) => `<button style="padding:14px 24px">Choice ${i}</button>`).join("") + "</main>");
    ok("ux: nine equal buttons are choice overload with no primary", many.includes("choice-overload") && many.includes("no-primary"), many.join(","));
    const q = await look('<main><h2>How will you play?</h2><button style="padding:14px 24px">Solo</button><button style="padding:14px 24px">With a GM</button><button style="padding:14px 24px">I am the GM</button></main>');
    ok("ux: a question's equal answers are not 'no primary'", !q.includes("no-primary"), q.join(","));
    const closed = await look('<main><button style="padding:14px 30px;background:#7a1f1f;color:#fff">Go</button><details><summary>More</summary><button></button></details></main>');
    ok("ux: controls inside a closed <details> are not on screen (no unlabelled finding)", !closed.includes("unlabelled"), closed.join(","));
    const mix = await page.evaluate(() => { document.body.innerHTML = '<p id="x" style="color:#222;background:color-mix(in srgb, #fff 95%, transparent)">Readable words here</p>'; return window.__ux.snapshot({}).lowContrast.length; });
    ok("ux: colours from color-mix() (color(srgb …)) are read correctly", mix === 0, String(mix));
    const cur = await page.evaluate(() => { document.body.innerHTML = '<main><button aria-current="page" style="padding:20px 60px;background:#7a1f1f;color:#fff">Adventure</button><button style="padding:14px 24px;background:#7a1f1f;color:#fff">Start scene</button><button>Note</button></main>'; const s = window.__ux.snapshot({}); return s.primary != null ? s.controls[s.primary].label : null; });
    ok("ux: the current tab (aria-current) is not taken for the next step", cur === "Start scene", String(cur));
    const grad = await page.evaluate(() => { document.body.innerHTML = '<main><button style="padding:14px 24px;background-image:linear-gradient(#8a2a1f,#5c1610);color:#fff">Continue</button><button style="padding:14px 24px">Later</button></main>'; const s = window.__ux.snapshot({}); return s.primary != null ? s.controls[s.primary].label : null; });
    ok("ux: a gradient-filled button counts as filled (the main action)", grad === "Continue", String(grad));
    const inl = await look('<main><p>Roll with a <span class="gl" role="button" tabindex="0">bane</span> if it is hard.</p><button style="padding:14px 30px;background:#7a1f1f;color:#fff">Roll</button></main>');
    ok("ux: a tappable word inside a sentence is not a small target", !inl.includes("small-target"), inl.join(","));
    ok("ux: ease falls with findings", ease([{ kind: "dead-end", sev: "fail" }]) === 75 && ease([]) === 100);
    ok("ux: persona sets (quick, all, ids)", P.pick("quick").length === 4 && P.pick("all").length >= 20 && P.pick("child,gm").map((p) => p.id).join() === "child,gm");
    await browser.close();
    const ux = require("../lib/ux");
    const out = path.join(os.tmpdir(), "pb-test-ux");
    const code = await quietly(() => ux.main(["--personas", "newbie,large-text", "--no-update-check", "--quiet", "--root", DEMO, "--out", out]));
    const R = JSON.parse(fs.readFileSync(path.join(out, "results.json"), "utf8"));
    ok("ux: the demo's tasks pass for a newbie and at 200% text", code === 0 && R.runs.length === 4 && R.runs.every((r) => r.metrics.done), R.runs.map((r) => r.id + ":" + r.findings.filter((f) => f.sev === "fail").map((f) => f.kind + " " + f.detail).join(";")).join(" | "));
    ok("ux: the report, interruptions and shots are written", /Stuck points|Personas/.test(fs.readFileSync(path.join(out, "index.html"), "utf8")) && R.interrupts.length >= 3 && fs.readdirSync(path.join(out, "shots")).length > 4);
    fs.rmSync(path.join(DEMO, "bots/reports/ux-history.json"), { force: true });
    // The update check: a "new version" served by the static server reaches the browser's own
    // service-worker update check (a browser route never did — 1.3.1 reported no prompt for every app).
    const swApp = (prompt) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "pb-sw-")); fs.writeFileSync(path.join(d, "sw.js"), "self.addEventListener('install', () => {}); self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));"); fs.writeFileSync(path.join(d, "index.html"), `<!doctype html><title>sw</title><script>navigator.serviceWorker.register("sw.js").then((r) => r.addEventListener("updatefound", () => { const w = r.installing; w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller && ${prompt}) document.body.insertAdjacentHTML("beforeend", '<div class="upd">A new version — reload</div>'); }); }));</script>`); return d; };
    const { serve: serveApp, launch: launchB } = require("../core/env");
    const upB = await launchB();
    for (const [prompt, want, name] of [[true, true, "ux: the update check serves a new service worker and sees the app's prompt"], [false, false, "ux: an app that never prompts is still reported (no false pass)"]]) {
      const dir = swApp(prompt); const srv = await serveApp(dir);
      const r = await ux.updateCheck({ browser: upB, url: srv.url, override: srv.override, adapter: { modes: ["solo"], ux: { update: { sw: "sw.js", prompt: ".upd" } } }, outDir: out });
      ok(name, !!r && r.ok === want, JSON.stringify(r));
      srv.server.close(); fs.rmSync(dir, { recursive: true, force: true });
    }
    await upB.close();
  }

  // ---- functionality checks (1.4.0): explore, health, chaos, re-run / regressions ----
  await require("./functional")({ ok, eq, quietly, DEMO });
  // ---- rules checks (1.5.0): dice fairness, examples, edge values, random states, number changes ----
  await require("./rulescheck")({ ok, eq, quietly, DEMO });
  await require("./uicheck")({ ok, eq, quietly, DEMO });
  await require("./uxmore")({ ok, eq, quietly, DEMO });

  // ---- init on a fresh project ----
  const fresh = fs.mkdtempSync(path.join(os.tmpdir(), "pb-init-"));
  fs.copyFileSync(path.join(DEMO, "index.html"), path.join(fresh, "index.html"));
  fs.writeFileSync(path.join(fresh, "package.json"), JSON.stringify({ name: "my-game", private: true }));
  await quietly(() => require("../lib/init").main(["--root", fresh, "--no-install"]));
  const pkg = JSON.parse(fs.readFileSync(path.join(fresh, "package.json"), "utf8"));
  ok("init pins play-bots to this release", /#v\d+\.\d+\.\d+$/.test(pkg.devDependencies["play-bots"] || ""), pkg.devDependencies["play-bots"]);
  ok("init adds the bots scripts", pkg.scripts.bots === "play-bots run" && pkg.scripts["bots:quick"] === "play-bots run --quick");
  ok("init adds the UX bots: scripts, the ux-stranger agent, .gitignore", pkg.scripts["bots:ux"] === "play-bots ux" && fs.existsSync(path.join(fresh, ".claude/agents/ux-stranger.md")) && /bots\/\.ux-drive\//.test(fs.readFileSync(path.join(fresh, ".gitignore"), "utf8")));
  ok("init writes a starter adapter, the agent, the skill and .gitignore lines", ["bots/adapters/my-game/index.js", "bots/adapters/my-game/flows.js", "bots/adapters/my-game/referee.js", ".claude/agents/solo-rpg-playtester.md", ".claude/skills/play-bots/SKILL.md"].every((f) => fs.existsSync(path.join(fresh, f))) && /bots\/reports\//.test(fs.readFileSync(path.join(fresh, ".gitignore"), "utf8")));
  ok("init installs the game tester: skill, checker, its memory, the shared docs", ["game-tester/SKILL.md"].map((f) => ".claude/skills/" + f).concat([".claude/agents/game-tester-checker.md", ".claude/game-tester/LESSONS.md", ".claude/game-tester/STATE.md", ".claude/game-tester/RUNLOG.md", ".claude/game-tester/CASES.md", "docs/LESSONS-FOR-OTHER-APPS.md", "docs/game-app-testing-guide.md", "docs/play-together-prompt.md"]).every((f) => fs.existsSync(path.join(fresh, f))) && /my-game/.test(fs.readFileSync(path.join(fresh, ".claude/skills/game-tester/SKILL.md"), "utf8")) && !/\{\{/.test(fs.readFileSync(path.join(fresh, ".claude/skills/game-tester/SKILL.md"), "utf8")));
  fs.appendFileSync(path.join(fresh, ".claude/game-tester/LESSONS.md"), "| L8 | mine |\n");
  fs.appendFileSync(path.join(fresh, "docs/LESSONS-FOR-OTHER-APPS.md"), "\n### My game log\n");
  fs.writeFileSync(path.join(fresh, "bots/adapters/my-game/flows.js"), fs.readFileSync(path.join(fresh, "bots/adapters/my-game/flows.js"), "utf8") + "\n// mine\n");
  await quietly(() => require("../lib/init").main(["--root", fresh, "--no-install", "--update"]));
  ok("init --update keeps the tester's memory and the project's lessons file", /L8 \| mine/.test(fs.readFileSync(path.join(fresh, ".claude/game-tester/LESSONS.md"), "utf8")) && /My game log/.test(fs.readFileSync(path.join(fresh, "docs/LESSONS-FOR-OTHER-APPS.md"), "utf8")));
  ok("init --update never touches your adapter", /\/\/ mine/.test(fs.readFileSync(path.join(fresh, "bots/adapters/my-game/flows.js"), "utf8")));
  await quietly(() => require("../lib/init").main(["--root", fresh, "--no-install", "--main"]));
  let pm = JSON.parse(fs.readFileSync(path.join(fresh, "package.json"), "utf8"));
  await quietly(() => require("../lib/init").main(["--root", fresh, "--no-install", "--update"]));
  pm = JSON.parse(fs.readFileSync(path.join(fresh, "package.json"), "utf8"));
  ok("init --main follows main, adds bots:update, and --update keeps it on main", /#main$/.test(pm.devDependencies["play-bots"]) && /#main$/.test(pm.scripts["bots:update"] || ""), pm.devDependencies["play-bots"]);
  ok("init --main runs play-bots latest before test and bot runs (once)", ["pretest", "prebots", "prebots:quick", "prebots:ux"].every((s) => /^\(play-bots latest \|\| npm install --no-save [^)]*#main \|\| echo [^)]*\)$/.test(pm.scripts[s])), JSON.stringify(pm.scripts));
  process.env.PLAY_BOTS_LATEST = "0";
  ok("play-bots latest: PLAY_BOTS_LATEST=0 skips it", require("../lib/latest").main([], { root: fresh }) === 0);
  delete process.env.PLAY_BOTS_LATEST;
  const starter = await quietly(() => run.main(["--quick", "--quiet", "--root", fresh, "--out", path.join(os.tmpdir(), "pb-test-c")]));
  ok("the starter adapter plays the app straight away", starter.results[0].pass && starter.results[0].steps > 5, starter.results[0].findings.map((f) => f.message).join(" · "));

  // ---- the AI player's driver ----
  const drive = require("../lib/drive");
  let out = "";
  const capture = async (fn) => { const log = console.log; out = ""; console.log = (s) => { out += s + "\n"; }; try { return await fn(); } finally { console.log = log; } };
  fs.rmSync(path.join(DEMO, "bots/.drive"), { recursive: true, force: true });
  await capture(() => drive.main(["new", "solo", "3"], { root: DEMO }));
  ok("drive: new seats a table", /New Solo table/.test(out), out.slice(0, 200));
  await capture(() => drive.main(["do", "Roll", "journal"], { root: DEMO }));
  ok("drive: do + the adapter's own verb", /pressed: Roll/.test(out) && /A roll of \d+/.test(out), out.slice(0, 300));
  await capture(() => drive.main(["journal"], { root: DEMO }));
  ok("drive: state carries over between calls", /A roll of \d+/.test(out));
  fs.rmSync(path.join(DEMO, "bots/.drive"), { recursive: true, force: true });

  await require("./understand")({ ok, quietly, DEMO });

  console.log(`\n${fail ? "FAILED" : "ALL PASSED"} — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("FATAL", e.stack || e.message); process.exit(2); });
