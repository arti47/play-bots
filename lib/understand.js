/* lib/understand.js — play-bots understand: does a person who has never played know what to do on every screen?
   The other checks prove the app works; this one is about human understanding: what do I do next, which button, what happens,
   what do I type, what must I not do, where am I, am I finished? Two halves:
     fixed checks   on every screen the adapter lists: a box with no idea to tap, buttons that don't say when to pick them,
                    unexplained game words, rulebook talk, help naming a button that isn't there, cut-off words, no way out…
     beginners      two AI readers who have never played — `careful` (reads all, never guesses) and `hurried` (skims, taps the big
                    button) — answer ten questions per screen, or play a whole game on a phone that refuses a tap until they have
                    said what they think it does. Wrong, unsure (< 70%) or needing help = a problem.

     play-bots understand [--screens a,b] [--app <git revision>] [--was] [--strict]      the fixed checks (+ pictures and words)
     play-bots understand pack [--screens a,b] [--out dir]     numbered pictures and words for the readers, without the answers
     play-bots understand mark <dir>                           mark the readers' answers (careful.json, hurried.json in that folder)
     play-bots understand report                               one list, worst first, from every mark so far
     play-bots understand play <session> open [--who careful|hurried] [--app rev]   a phone for a beginner; then
       see · answer '<json>' · tap <n> · type <n> "<text>" · pick <n> "<option>" · down · up · after '<json>' · nextday · note "…" · end '<json>'
       --game g  --root dir  --quiet

   Screens come from adapter.understand.screens, or adapter.ui.screens when there is none — a game with a ui block needs nothing more.
   adapter.understand (all optional):
     screens: [{ name, open(u), truth?, ask?, storage?: false, wait?, was?: revision, said?: "the person's own words" }]
       truth = what a player should understand (for marking) · ask = an extra question for the readers
       was / said = a screen that confused a real person, on the version they saw: --was must find it again (the proof)
     setup(u)      run once; its stored data is loaded before every screen (default: ui.setup)
     sel: { card, title, idea, reason, remind, tabs }   CSS (see core/ux/understand.js) · known: page-function source
     extra: page-function source → [{ what, level?, id? }]   the game's own checks (e.g. "the story ends and nothing says whose turn it is")
     talk: [regex]  rulebook wording that has no place in the main text · ideasText: regex · accept: [{ kind, screen?, why }]
     dice: [[sides, value], …]   dice for `play`, so every kind of result turns up (needs rulebook.setDice)
     hint            one line the beginners are told (what a friend would say about the game)
   jargon, terms, dialog, nav, result and help come from adapter.ux.
   Exit: 0 · 1 a screen won't open or a page error (with --strict: any unclear screen; with --was: one it no longer finds) · 2 bad input. */
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http"), cp = require("child_process");
const { serve, launch } = require("../core/env");
const { preparePage } = require("../core/runner");
const OBSERVE = require("../core/ux/observe");
const { SCRIPT, KIND } = require("../core/ux/understand");
const project = require("./project"), { makeU } = require("./verbs");

const opt = (argv, n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const FREEZE = "try { sessionStorage.setItem('pb.und', '1'); } catch (_) {}";
const load = (st) => `(() => { try { if (sessionStorage.getItem("pb.undLoaded")) return; sessionStorage.setItem("pb.undLoaded", "1"); const d = ${JSON.stringify(st || {})}; for (const k in d) localStorage.setItem(k, d[k]); } catch (_) {} })();`;
const dump = (page) => page.evaluate(() => Object.fromEntries(Object.entries(localStorage))).catch(() => ({}));
const settle = async (page, ms = 250) => { await page.evaluate(() => window.__ux && window.__ux.settle(150, 3000)).catch(() => {}); await page.waitForTimeout(ms); };

function context(argv, o = {}) {
  const root = project.findRoot(opt(argv, "--root") || o.root || process.cwd()), adapter = project.loadAdapter(root, opt(argv, "--game") || process.env.BOTS_GAME), N = adapter.understand || {}, X = adapter.ux || {}, U = adapter.ui || {};
  const out = path.resolve(root, opt(argv, "--reports", path.join("bots", "reports", "understand")));
  const cfg = JSON.parse(JSON.stringify({ dialog: X.dialog, nav: X.nav, result: X.result, help: X.help, jargon: X.jargon || [], ...(N.sel || {}), known: N.known, extra: N.extra, ideasText: N.ideasText, talk: (N.talk || []).map((r) => (r instanceof RegExp ? r.source : r)) }));
  const list = (N.screens || U.screens || [{ name: "First screen", storage: false, open: async () => {} }]).map((s) => ({ ...s, id: slug(s.name) }));
  const mode = N.mode || U.mode || (adapter.quickModes || adapter.modes || []).find((m) => !(adapter.network && adapter.network(m))) || adapter.modes[0];
  return { root, adapter, N, X, U, out, cfg, list, mode, uxcfg: JSON.parse(JSON.stringify({ nav: X.nav, help: X.help, explained: X.explained, result: X.result, dialog: X.dialog, screen: X.screen, route: X.route })) };
}
// the app as it was at a git revision, unpacked once (the project's own files are never touched)
function appAt(C, rev) {
  const now = project.appRoot(C.root, C.adapter); if (!rev || rev === "now") return now;
  const git = (a, o) => cp.execFileSync("git", a, { cwd: now, maxBuffer: 1 << 29, stdio: ["ignore", "pipe", "pipe"], ...o }), sha = git(["rev-parse", rev + "^{commit}"]).toString().trim();
  const d = path.join(os.tmpdir(), "pb-app-" + slug(path.basename(C.root)) + "-" + sha.slice(0, 12)); if (fs.existsSync(path.join(d, ".done"))) return d;
  fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); cp.execFileSync("tar", ["-x", "-C", d], { input: git(["archive", "--format=tar", sha]) }); fs.writeFileSync(path.join(d, ".done"), ""); return d;
}
const words = (page, cfg) => page.evaluate((c) => window.__und.text(c), cfg);
const checks = (page, cfg) => page.evaluate((c) => window.__und.check(c), cfg);
async function newPage(browser, C, store, first) {
  const lvl = C.X.level ? C.X.level("new") : "", { page, pageErrors } = await preparePage(browser, first ? { ...C.adapter, initScript: null } : C.adapter, C.mode, 4242, [load(store), first ? lvl : "", FREEZE].join("\n"), { pageOpts: { hasTouch: true } });
  await page.addInitScript(OBSERVE); await page.addInitScript(SCRIPT); page.on("dialog", (d) => { page.asked = d.message(); d.accept().catch(() => {}); });
  return { page, pageErrors };
}

async function scan(argv, o = {}) {
  const C = context(argv, o), was = argv.includes("--was"), only = opt(argv, "--screens"), quiet = argv.includes("--quiet"), say = quiet ? () => {} : console.log;
  const names = only && only.split(",").map((x) => slug(x)), todo = C.list.filter((s) => (!names || names.some((n) => s.id.includes(n))) && (!was || s.was)), order = todo.map((s) => s.id);
  if (!todo.length) { console.error(was ? "No screen has `was` (a version that confused someone)." : "No such screen. Screens: " + C.list.map((s) => s.name).join(" · ")); return 2; }
  const dir = path.join(C.out, was ? "was" : "now"); fs.mkdirSync(dir, { recursive: true });
  const browser = await launch(), servers = {}, res = [], entry = C.adapter.entry || "/index.html";
  const at = async (rev) => { const d = appAt(C, rev); servers[d] = servers[d] || serve(d); return (await servers[d]).url; };
  const setup = C.N.setup || C.U.setup, stores = {};
  const store = async (rev) => { if (!setup) return {}; const k = rev || "now"; stores[k] = stores[k] || (async () => { const { page } = await newPage(browser, C, {}, false); await page.goto((await at(rev)) + entry, { waitUntil: "load" }); await settle(page); await setup(makeU(page, C.adapter)); await page.waitForTimeout(200); const st = await dump(page); await page.context().close(); return st; })(); return stores[k]; };
  const one = async (sc) => { const rev = was ? sc.was : opt(argv, "--app"); let page, errs = [];
    const r = { id: sc.id, name: sc.name, version: rev || "now", text: "", found: [], boxes: [], ask: sc.ask || "", truth: sc.truth || "", said: sc.said || "", errors: [] };
    try { const st = sc.storage === false ? {} : await store(rev), p = await newPage(browser, C, st, sc.storage === false); page = p.page; errs = p.pageErrors; await page.goto((await at(rev)) + entry, { waitUntil: "load" }); await settle(page);
      await sc.open(makeU(page, C.adapter)); await settle(page, sc.wait || 300); r.text = await words(page, C.cfg); r.found = (await checks(page, C.cfg)).filter((f) => !(C.N.accept || []).some((a) => a.kind === f.id && (!a.screen || new RegExp(a.screen, "i").test(sc.name)))); r.boxes = await page.evaluate(() => window.__und.boxes()); await page.screenshot({ path: path.join(dir, sc.id + ".png") });
    } catch (e) { r.errors.push("couldn't open: " + e.message.split("\n")[0]); }
    r.errors.push(...errs.slice(0, 3)); res.push(r); if (page) await page.context().close().catch(() => {}); };
  const q = todo.slice(); await Promise.all([0, 1, 2].map(async () => { while (q.length) await one(q.shift()); }));
  res.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  if (!was) { const B = {}; res.forEach((r) => r.boxes.forEach(([id, p]) => { (B[id] = B[id] || {})[p] = r; })); for (const id in B) if (Object.keys(B[id]).length > 1) Object.values(B[id])[1].found.push({ id: "name-changes", level: "rough", what: id + ": " + Object.keys(B[id]).join(" / ") }); }
  // the same fault in the same words on more than three screens is one fault (a header button, a footer line): said once
  const every = []; { const G = {}; res.forEach((r) => r.found.forEach((f) => { const k = f.id + "|" + f.what; (G[k] = G[k] || []).push(r); })); for (const k in G) if (G[k].length > 3) { const f = G[k][0].found.find((x) => x.id + "|" + x.what === k); every.push({ ...f, screens: G[k].length }); G[k].forEach((r) => { r.found = r.found.filter((x) => x.id + "|" + x.what !== k); }); } }
  await browser.close(); for (const d in servers) (await servers[d]).server.close();
  const prev = fs.existsSync(path.join(dir, "scan.json")) && names ? J(path.join(dir, "scan.json")).filter((r) => !res.some((x) => x.id === r.id)) : []; fs.writeFileSync(path.join(dir, "scan.json"), JSON.stringify(prev.concat(res), null, 1));
  const n = (l) => res.flatMap((r) => r.found).concat(every).filter((f) => f.level === l).length, bad = res.filter((r) => r.errors.length), missed = was ? res.filter((r) => !r.found.length && !r.errors.length) : [];
  for (const r of res) { say((r.errors.length ? "! " : r.found.some((f) => f.level === "unclear") ? "✗ " : r.found.length ? "· " : "✓ ") + r.name + (was ? "  (" + r.version + ")" : "")); r.errors.forEach((e) => say("    " + e)); r.found.forEach((f) => say("    " + f.level + " · " + (KIND[f.id] || f.id) + ": " + f.what)); if (was && r.said) say("    a person said: “" + r.said + "”"); }
  if (every.length) { say("\nOn many screens:"); every.forEach((f) => say("    " + f.level + " · " + (KIND[f.id] || f.id) + ": " + f.what + " (" + f.screens + " screens)")); }
  say(`\n${res.length} screens · ${n("unclear")} unclear · ${n("rough")} rough` + (missed.length ? ` · the fixed checks see nothing on ${missed.map((r) => r.name).join(", ")} (let the beginners read those)` : "") + `\nPictures and words: ${path.relative(process.cwd(), dir)} · next: play-bots understand pack`);
  if (!was && !names && !opt(argv, "--app")) { const w = require("./trends").record(C.root, "understand", { screens: res.length, unclear: n("unclear"), rough: n("rough") }); if (w.length) say(require("./trends").say(w)); }
  return bad.length || (argv.includes("--strict") && n("unclear")) ? 1 : 0;
}

// numbered pictures and words, with nothing that gives the answer away
function pack(argv, o = {}) {
  const C = context(argv, o), src = path.join(C.out, argv.includes("--was") ? "was" : "now"), f = path.join(src, "scan.json"); if (!fs.existsSync(f)) { console.error("Run play-bots understand first."); return 2; }
  const only = opt(argv, "--screens"), names = only && only.split(",").map(slug), R = J(f).filter((r) => r.text && (!names || names.some((n) => r.id.includes(n))));
  const dir = path.resolve(opt(argv, "--out", path.join(os.tmpdir(), "pb-read-" + slug(path.basename(C.root)) + (argv.includes("--was") ? "-b" : "-a")))); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const key = R.map((r, i) => { const n = String(i + 1).padStart(2, "0"); fs.copyFileSync(path.join(src, r.id + ".png"), path.join(dir, n + ".png")); fs.writeFileSync(path.join(dir, n + ".txt"), r.text + (r.ask ? "\n\n=== EXTRA QUESTION ===\n" + r.ask : "")); return { n, id: r.id }; });
  fs.writeFileSync(path.join(dir, "README.md"), (C.N.hint ? "A friend told you only this: " + C.N.hint + "\n\n" : "") + key.length + " screens: 01.png + 01.txt … Read each picture and its words, in order. Write your answers to careful.json or hurried.json (your name) in this folder.\n");
  fs.mkdirSync(path.join(C.out, "keys"), { recursive: true }); fs.writeFileSync(path.join(C.out, "keys", slug(dir) + ".json"), JSON.stringify({ src, key }));
  if (!argv.includes("--quiet")) console.log(`${key.length} screens in ${dir}\nNow start two fresh agents of type "comprehension-beginner" (never one that knows the app):\n  "You are the careful beginner. Read ${dir}"\n  "You are the hurried beginner. Read ${dir}"\nThen: npx play-bots understand mark ${dir}`);
  return 0;
}
const norm = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// the mechanical half of marking; `judged.json` in the folder adds what needs understanding: { "<screen id>": { careful?: "stuck", hurried?, fix, title } }
function mark(argv, o = {}) {
  const dir = path.resolve(argv[0] || ""), C = context(argv, o), kf = path.join(C.out, "keys", slug(dir) + ".json"); if (!argv[0] || !fs.existsSync(kf)) { console.error("play-bots understand mark <the folder pack made>"); return 2; }
  const { src, key } = J(kf), S = J(path.join(src, "scan.json")), V = fs.existsSync(path.join(dir, "judged.json")) ? J(path.join(dir, "judged.json")) : {}, L = [];
  for (const who of ["careful", "hurried"]) { const f = path.join(dir, who + ".json"); if (!fs.existsSync(f)) continue; const A = J(f); key.forEach((k, i) => { const a = A.find((x) => String(x.n).padStart(2, "0") === k.n) || A[i]; if (!a) return; const r = S.find((x) => x.id === k.id) || {}, v = V[k.id] || {}, u = [].concat(a.unclear || []).map(String), p = norm(a.proof);
    const m = !(+a.sure >= 70) || String(a.help) === "true" || !p || !norm(r.text).includes(p) ? "guessed" : u.length >= 3 ? "rough" : "clear";
    L.push({ id: k.id, title: v.title || r.name || k.id, who, mark: v[who] || m, sure: +a.sure || 0, thought: `${a.sure}% sure. ${a.next || ""}${a.button ? " Would press: " + a.button + "." : ""}${a.extra ? " Asked “" + r.ask + "”: " + a.extra : ""}`, unclear: u, truth: r.truth || "", fix: v.fix || "", shot: path.join(src, k.id + ".png") }); }); }
  if (!L.length) { console.error("No careful.json or hurried.json in " + dir); return 2; }
  fs.mkdirSync(path.join(C.out, "marks"), { recursive: true }); fs.writeFileSync(path.join(C.out, "marks", slug(dir) + ".json"), JSON.stringify(L, null, 1));
  if (!argv.includes("--quiet")) { const by = {}; L.forEach((m) => { by[m.mark] = (by[m.mark] || 0) + 1; }); console.log(Object.entries(by).map(([k, v]) => v + " " + k).join(" · ")); console.log("\nCompare `next`, `button` and `extra` with the truth yourself (or give it to the comprehension-marker agent): a confident wrong answer looks clear here.\nWrite what you find to " + path.join(dir, "judged.json") + " and run mark again."); }
  return report(argv.slice(1), o);
}
function report(argv, o = {}) {
  const C = context(argv, o), W = { stuck: 3, guessed: 2, rough: 1, clear: 0 }, N = { 3: "Stuck", 2: "Guessed", 1: "Rough" }, d = path.join(C.out, "marks"), M = {}; if (!fs.existsSync(d)) { console.error("Nothing marked yet: play-bots understand mark <folder>"); return 2; }
  for (const f of fs.readdirSync(d).sort((a, b) => fs.statSync(path.join(d, a)).mtimeMs - fs.statSync(path.join(d, b)).mtimeMs)) { const seen = new Set(); for (const m of J(path.join(d, f))) { if (!seen.has(m.id)) { seen.add(m.id); M[m.id] = []; } M[m.id].push(m); } }   // a newer reading replaces an older one
  const list = Object.values(M).map((L) => ({ L, w: Math.max(...L.map((m) => W[m.mark] || 0)), s: L.reduce((n, m) => n + (W[m.mark] || 0), 0) })).sort((a, b) => b.w - a.w || b.s - a.s), bad = list.filter((x) => x.w);
  const e = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]), pic = (p) => { try { return `<img loading="lazy" alt="the screen" src="data:image/png;base64,${fs.readFileSync(p).toString("base64")}">`; } catch (_) { return ""; } };
  const file = path.join(C.out, "index.html"), cnt = [3, 2, 1].map((n) => list.filter((x) => x.w === n).length + " " + N[n].toLowerCase()).join(" · ") + " · " + (list.length - bad.length) + " clear";
  fs.writeFileSync(file, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>What confuses a beginner</title><style>body{font:16px/1.5 system-ui;margin:0 auto;max-width:860px;padding:16px;background:#f6f6f3;color:#1f2a26}article{background:#fff;border-radius:14px;padding:14px 16px;margin:14px 0;border-left:6px solid #999}.w3{border-color:#a92f28}.w2{border-color:#c98a1b}img{width:220px;float:right;margin:0 0 8px 16px;border:1px solid #ccc;border-radius:10px}h2{margin:0 0 6px;font-size:18px}article::after{content:"";display:block;clear:both}@media(max-width:560px){img{float:none;width:100%;margin:8px 0}}</style><h1>What confuses a beginner in ${e(C.adapter.name)}</h1><p>${list.length} screens or moments · ${cnt}</p>`
    + bad.map((x, i) => `<article class="w${x.w}">${pic(x.L[0].shot)}<h2>${i + 1}. ${e(x.L[0].title)} — ${N[x.w]}</h2>${x.L.filter((m) => W[m.mark]).map((m) => `<p><b>${e(m.who)} (${e(m.mark)}):</b> ${e(m.thought)}</p>${(m.unclear || []).length ? "<ul>" + m.unclear.slice(0, 6).map((u) => `<li>${e(u)}</li>`).join("") + "</ul>" : ""}`).join("")}${x.L[0].truth ? `<p><b>What is true:</b> ${e(x.L[0].truth)}</p>` : ""}${x.L.find((m) => m.fix) ? `<p><b>Suggested fix:</b> ${e(x.L.find((m) => m.fix).fix)}</p>` : ""}</article>`).join("") + "</html>");
  if (!argv.includes("--quiet")) console.log("\n" + bad.map((x, i) => `${i + 1}. [${N[x.w]}] ${x.L[0].title}${x.L.find((m) => m.fix) ? ": " + x.L.find((m) => m.fix).fix : ""}`).join("\n") + `\n\n${list.length} looked at · ${cnt}\nReport: ${path.relative(process.cwd(), file)}`);
  return 0;
}

// ---------- a phone for a beginner ----------
const NEED = ["next", "button", "will_happen", "type", "avoid", "sure", "proof"], MORE = ["ignore", "where_am_i", "way_back", "finished"];
async function play(argv, o = {}) {
  const [ses, cmd, ...rest] = argv; if (!ses || !cmd || /^--/.test(ses)) { console.error("play-bots understand play <session> open|see|answer|tap|type|pick|down|up|after|nextday|note|end"); return 2; }
  const root = project.findRoot(opt(argv, "--root") || o.root || process.cwd()), DIR = path.join(os.tmpdir(), "pb-play-" + slug(path.basename(root)) + "-" + slug(ses)), PORT = path.join(DIR, "port");
  if (cmd === "__daemon") return daemon(ses, DIR, PORT, rest, root);
  const send = (k, a) => new Promise((ok, no) => { const r = http.request({ host: "127.0.0.1", port: +fs.readFileSync(PORT, "utf8"), method: "POST" }, (x) => { let b = ""; x.on("data", (d) => { b += d; }).on("end", () => ok(b)); }); r.on("error", no); r.end(JSON.stringify({ k, a })); });
  if (cmd === "open") { if (fs.existsSync(PORT)) await send("quit", []).catch(() => {}); fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(DIR, { recursive: true }); const err = path.join(DIR, "err.txt"); cp.spawn(process.execPath, [__filename, "play", ses, "__daemon", ...rest, "--root", root], { detached: true, stdio: ["ignore", "ignore", fs.openSync(err, "w")] }).unref(); for (let i = 0; i < 120 && !fs.existsSync(PORT); i++) await new Promise((r) => setTimeout(r, 250)); if (!fs.existsSync(PORT)) { console.error("The phone didn't start:\n" + fs.readFileSync(err, "utf8").slice(-1200)); return 2; } }
  if (!fs.existsSync(PORT)) { console.error(`No phone open for ${ses}: play-bots understand play ${ses} open`); return 2; }
  const a = rest.filter((x, i) => !/^--root$/.test(x) && !/^--root$/.test(rest[i - 1] || "")); console.log(await send(cmd === "open" ? "see" : cmd, a).catch(() => "The phone has stopped. Start again with open.")); return 0;
}
async function daemon(ses, DIR, PORT, argv, root) {
  const C = context(argv, { root }), who = opt(argv, "--who", "careful"), { server, url } = await serve(appAt(C, opt(argv, "--app"))), browser = await launch(), entry = C.adapter.entry || "/index.html";
  const log = [], kinds = new Set(); let page, errs = [], n = 0, cur = null, answered = false, pend = false, last = null;
  const LOG = path.join(C.out, "play", slug(ses)); fs.mkdirSync(LOG, { recursive: true }); const save = () => fs.writeFileSync(path.join(LOG, "log.json"), JSON.stringify({ who, log }, null, 1));
  const boot = async (st) => { const p = await newPage(browser, C, st || {}, true); page = p.page; errs = p.pageErrors; await page.goto(url + entry, { waitUntil: "load" }); await settle(page, 400); const D = C.N.dice, R = C.adapter.rulebook; if (D && R && R.setDice) await page.evaluate(`(${R.setDice})(${JSON.stringify(Array(8).fill(D).flat())})`).catch(() => {}); };
  await boot();
  const snap = () => page.evaluate((c) => window.__ux.snapshot(c), C.uxcfg);
  const see = async () => { await settle(page, 150); const s = await snap(), text = await words(page, C.cfg), png = path.join(DIR, String(++n).padStart(3, "0") + ".png"); await page.screenshot({ path: png }); fs.copyFileSync(png, path.join(LOG, path.basename(png)));
    if (text !== last) answered = false; last = text; cur = { shot: path.basename(png), sig: s.signature, text }; log.push({ t: "see", ...cur, fixed: await checks(page, C.cfg).catch(() => []) }); const ctl = s.controls.filter((c) => c.onScreen && (!c.covered || c.field) && c.y < s.H - 4 && c.y > -20);
    return `PICTURE: ${png}   ← look at it\n--- words on the screen ---\n${text}\n--- things you can touch ---\n${ctl.map((c) => c.i + (c.field ? " [box] " : c.disabled ? " (greyed out) " : "  ") + (c.seen || c.label)).join("\n")}${errs.length ? "\nERROR ON THE PAGE: " + errs.splice(0).join(" | ") : ""}\n--- ${answered ? "answered already" : "answer first: " + NEED.concat(kinds.has(cur.sig) ? [] : MORE).join(", ")}`; };
  const act = { see,
    async answer([s]) { if (!cur) return "see first"; let j; try { j = JSON.parse(s); } catch (e) { return "not valid JSON: " + e.message; } const miss = NEED.concat(kinds.has(cur.sig) ? [] : MORE).filter((x) => j[x] === undefined); if (miss.length) return "missing: " + miss.join(", "); const p = norm(j.proof), ok = p.length > 5 && norm(cur.text).includes(p); kinds.add(cur.sig); answered = true; log.push({ t: "answer", shot: cur.shot, sig: cur.sig, ...j, proof_on_screen: ok }); return ok ? "ok" : "ok (but your proof is NOT on the screen, so this counts as a guess)"; },
    async after([s]) { let j; try { j = JSON.parse(s); } catch (_) { return "not valid JSON"; } log.push({ t: "after", shot: cur && cur.shot, ...j }); pend = false; return "ok"; },
    async note([s]) { log.push({ t: "note", shot: cur && cur.shot, text: s }); return "ok"; },
    async tap([i]) { const b = await page.evaluate((x) => window.__ux.tapAt(x), +i); if (!b) return "no such number"; await page.waitForTimeout(80); await page.touchscreen.tap(b.x, b.y); log.push({ t: "tap", shot: cur.shot, on: b.label }); pend = true; await page.waitForTimeout(C.N.tapWait || 700); await page.evaluate(() => window.__ux.settle(400, 4000)).catch(() => {}); if (page.asked) { log.push({ t: "asked", text: page.asked }); page.asked = null; } return see(); },
    async type([i, v]) { const b = await page.evaluate((x) => window.__ux.tapAt(x), +i); if (!b || !b.field) return "that is not a box"; await page.touchscreen.tap(b.x, b.y); await page.waitForTimeout(100); await page.evaluate((x) => { const f = document.activeElement; if (f && "value" in f) { const P = f.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(P.prototype, "value").set.call(f, x); f.dispatchEvent(new Event("input", { bubbles: true })); f.dispatchEvent(new Event("change", { bubbles: true })); f.blur(); } }, v || ""); log.push({ t: "type", shot: cur.shot, on: b.label, text: v }); return see(); },
    async pick([i, v]) { const b = await page.evaluate((x) => window.__ux.tapAt(x), +i); if (!b) return "no such number"; const r = await page.evaluate(([x, y, w]) => { const e = document.elementFromPoint(x, y), s = e && e.closest("select"); if (!s) return "not a list"; const q = [...s.options].find((p) => p.textContent.toLowerCase().includes(w.toLowerCase())); if (!q) return "options: " + [...s.options].map((p) => p.textContent.trim()).join(" | "); s.value = q.value; s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new Event("change", { bubbles: true })); return ""; }, [b.x, b.y, v || ""]); return r || see(); },
    async down() { return scroll(1); }, async up() { return scroll(-1); },
    async nextday() { const st = await dump(page); await page.context().close(); await boot(st); log.push({ t: "nextday" }); pend = false; last = null; return see(); },
    async end([s]) { let j; try { j = JSON.parse(s); } catch (_) { j = { text: s }; } log.push({ t: "end", ...j }); setTimeout(quit, 150); return "saved in " + LOG; }, async quit() { setTimeout(quit, 50); return "bye"; } };
  const scroll = async (d) => { await page.evaluate(([d, sel]) => { const t = [...document.querySelectorAll(sel || "[role=dialog], dialog[open], .modal-card")].filter((e) => e.getClientRects().length).pop(), can = (e) => e.scrollHeight > e.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(e).overflowY), s = (t && (can(t) ? t : [...t.querySelectorAll("*")].find(can))) || document.scrollingElement; s.scrollBy(0, d * innerHeight * 0.55); }, [d, C.X.dialog]); await page.waitForTimeout(200); return see(); };
  const quit = async () => { save(); fs.rmSync(PORT, { force: true }); await browser.close().catch(() => {}); server.close(); process.exit(0); };
  const srv = http.createServer((q, r) => { let b = ""; q.on("data", (d) => { b += d; }).on("end", async () => { let out; try { const { k, a } = JSON.parse(b); out = !act[k] ? "unknown: " + k : /^(tap|type|pick|down|up)$/.test(k) && pend ? "first say what happened after your last tap: after '{\"as_expected\":true,\"what\":\"…\"}'" : /^(tap|type|pick)$/.test(k) && !answered ? "answer first" : await act[k](a); } catch (e) { out = "that didn't work: " + e.message.split("\n")[0]; } save(); r.end(out); }); });
  srv.listen(0, "127.0.0.1", () => fs.writeFileSync(PORT, String(srv.address().port))); setTimeout(quit, 3 * 3600e3); return new Promise(() => {});
}

async function main(argv = process.argv.slice(2), o = {}) {
  if (argv.includes("--help") || argv[0] === "help") { console.log(fs.readFileSync(__filename, "utf8").split("*/")[0].replace(/^\/\*\s*/, "")); return 0; }
  const sub = { pack, mark, report, play }[argv[0]]; return sub ? sub(argv.slice(1), o) : scan(argv[0] === "scan" ? argv.slice(1) : argv, o);
}
module.exports = { main, appAt };
if (require.main === module) main().then((c) => process.exit(c || 0)).catch((e) => { console.error(e.stack || e.message); process.exit(2); });
