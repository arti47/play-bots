/* lib/ux-drive.js — the AI stranger's driver (play-bots ux drive …). The stranger is a person who
   has never seen the app: it gets ONLY what is on screen — a screenshot and the visible words, with
   the controls numbered — never test tags, routes or game state. A browser stays open between
   calls (a small local server started by `new`), so dialogs and half-finished actions survive.

     play-bots ux drive new [--persona id] [--goal "…"] [--ready] [--from capture.json] [--seed N]
                                       a fresh first launch (or, with --ready, the adapter's setup has made a hero;
                                       --from starts where an "I'm stuck" capture was saved)
     play-bots ux drive look           screenshot + visible text + numbered controls
     play-bots ux drive glance         a 3-second look: answer with `answer "what is this screen for, what would you tap"` before `look`
     play-bots ux drive predict "…"    say what you expect the next tap to do (do this before every tap)
     play-bots ux drive tap <n|"label">   tap; prints the new screen. Then: `ok` or `surprise "what happened instead"`
     play-bots ux drive type <n> "…"   type into field n          choose <n> "option"   pick in a list
     play-bots ux drive back           the phone's back gesture     scroll up|down
     play-bots ux drive think "…"      thinking aloud (logged with the screen)
     play-bots ux drive stuck "…"      you don't know what to do next — say why
     play-bots ux drive ok | surprise "…"   did the last tap do what you predicted?
     play-bots ux drive quiz           questions the app should have taught you; answer each with `answer "…"`
     play-bots ux drive answer "…"     answer the current glance or quiz question
     play-bots ux drive explain "…"    teach-back: explain to a friend how to play, from memory
     play-bots ux drive critic "…"     design critique of the current screen (one primary action? plain words? state visible? a way back?)
     play-bots ux drive interrupt reload|week|background   real-life interruptions
     play-bots ux drive end [done|gave-up]   write the session to bots/reports/ux-ai/ (merged into the next ux report)
     play-bots ux drive personas       list the personas and their briefs                                 */
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const project = require("./project");

function pull(argv, flag) { const i = argv.indexOf(flag); if (i < 0) return [argv, null]; return [argv.filter((_, k) => k !== i && k !== i + 1), argv[i + 1]]; }

async function main(argvIn = process.argv.slice(2), o = {}) {
  let [argv, rootOpt] = pull(argvIn, "--root");
  const root = project.findRoot(rootOpt || o.root || process.cwd());
  const DIR = path.join(project.botsDir(root), ".ux-drive");
  const FILE = path.join(DIR, "server.json");
  const cmd = argv[0];
  if (!cmd || cmd === "help") { console.log(fs.readFileSync(__filename, "utf8").split("*/")[0].replace(/^\/\*\s*/, "")); return 0; }
  if (cmd === "personas") { for (const p of require("../core/ux/personas").LIST) console.log(`${p.id.padEnd(16)} ${p.label} — ${p.brief}`); return 0; }
  if (cmd === "--daemon") return daemon(root, DIR, FILE, argv.slice(1));
  if (cmd === "new") {
    try { const s = JSON.parse(fs.readFileSync(FILE, "utf8")); await send(s.port, ["quit"]).catch(() => {}); } catch (_) {}
    fs.mkdirSync(DIR, { recursive: true }); try { fs.unlinkSync(FILE); } catch (_) {}
    const child = spawn(process.execPath, [__filename, "--daemon", ...argv.slice(1), "--root", root], { detached: true, stdio: ["ignore", fs.openSync(path.join(DIR, "daemon.log"), "w"), fs.openSync(path.join(DIR, "daemon.log"), "a")] });
    child.unref();
    for (let i = 0; i < 150; i++) { await new Promise((r) => setTimeout(r, 200)); if (fs.existsSync(FILE)) break; }
    if (!fs.existsSync(FILE)) { console.error("The driver didn't start:\n" + fs.readFileSync(path.join(DIR, "daemon.log"), "utf8").slice(-1500)); return 2; }
    const s = JSON.parse(fs.readFileSync(FILE, "utf8"));
    console.log(await send(s.port, ["look"]));
    return 0;
  }
  let s; try { s = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (_) { console.error("No session: play-bots ux drive new [--persona id] [--goal \"…\"]"); return 2; }
  try { console.log(await send(s.port, argv)); } catch (e) { console.error("The driver has stopped (" + e.message + "). Start again with: play-bots ux drive new"); return 2; }
  return 0;
}

function send(port, argv) {
  return new Promise((res, rej) => { const body = JSON.stringify({ argv }); const req = http.request({ host: "127.0.0.1", port, method: "POST", path: "/", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } }, (r) => { let d = ""; r.on("data", (c) => (d += c)); r.on("end", () => res(d)); }); req.on("error", rej); req.end(body); });
}

async function daemon(root, DIR, FILE, args) {
  let [argv, persona] = pull(args, "--persona"); let goal; [argv, goal] = pull(argv, "--goal"); let from; [argv, from] = pull(argv, "--from"); let seedS; [argv, seedS] = pull(argv, "--seed"); let game; [argv, game] = pull(argv, "--game"); [argv] = pull(argv, "--root");
  const ready = argv.includes("--ready");
  const P = require("../core/ux/personas");
  const per = P.byId[persona || "newbie"] || P.byId.newbie;
  const adapter = project.loadAdapter(root, game || process.env.BOTS_GAME);
  const ux = adapter.ux || {};
  const { serve, launch, seedScript } = require("../core/env");
  const OBSERVE = require("../core/ux/observe");
  const { checkScreen } = require("../core/ux/checks");
  const { server, url } = await serve(project.appRoot(root, adapter));
  const browser = await launch();
  const context = await browser.newContext({ viewport: per.viewport, reducedMotion: "reduce", serviceWorkers: "block", hasTouch: per.viewport.width < 800 });
  const page = await context.newPage();
  if (adapter.blockRoutes) for (const pat of adapter.blockRoutes) await page.route(pat, (rt) => rt.abort());
  const seed = parseInt(seedS || "7", 10);
  await page.addInitScript(seedScript(seed));
  if (from) { const cap = JSON.parse(fs.readFileSync(from, "utf8")); await page.addInitScript((st) => { if (sessionStorage.getItem("pb.restored")) return; sessionStorage.setItem("pb.restored", "1"); localStorage.clear(); for (const k in st) localStorage.setItem(k, st[k]); }, cap.storage || {}); if (!goal) goal = cap.note || "carry on from where the player got stuck"; }
  if (ux.level) { const l = ux.level(per.level); if (l) await page.addInitScript(l); }
  if (per.filter || (per.fontScale && per.fontScale !== 1)) await page.addInitScript(`(() => { const s = document.createElement("style"); s.textContent = ${JSON.stringify((per.filter ? `html{filter:${per.filter} !important}` : "") + (per.fontScale !== 1 ? `html{zoom:${per.fontScale} !important}` : ""))}; document.addEventListener("DOMContentLoaded", () => document.head.appendChild(s)); })();`);
  await page.addInitScript(OBSERVE);
  if (ready) { const { makeContext } = require("../core/runner"); if (adapter.initScript) await page.addInitScript(adapter.initScript(adapter.modes[0])); await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "load" }); const { ctx } = makeContext({ devices: [{ name: "device", page, pageErrors: [] }], adapter, mode: adapter.modes[0], seed, opts: adapter.quick || {}, outDir: DIR }); await adapter.setup(ctx).catch(() => {}); }
  else await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "load" });
  await page.evaluate(() => window.__ux.settle(200, 4000));
  const cfg = { nav: ux.nav, help: ux.help, explained: ux.explained, result: ux.result, dialog: ux.dialog, screen: ux.screen };
  const S = { persona: per.id, brief: per.brief, goal: goal || (ux.strangerGoals || ["Play one scene of the game and make one roll"])[0], at: new Date().toISOString(), thoughts: [], surprises: 0, stuck: 0, taps: 0, hes: [], findings: [], quiz: null, teachBack: "", critique: [], n: 0, predicted: null, lastLook: Date.now(), glance: null, q: 0, answers: [] };
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const shot = async () => { const f = path.join(DIR, `look-${String(++S.n).padStart(3, "0")}.png`); await page.screenshot({ path: f }); return f; };
  const screenName = async () => (await page.evaluate((c) => window.__ux.snapshot(c), cfg)).signature;
  const finding = async (kind, detail) => { const f = path.join(DIR, `find-${S.findings.length + 1}.png`); await page.screenshot({ path: f }).catch(() => {}); const outShot = path.join(project.botsDir(root), "reports", "ux-ai", "shots"); fs.mkdirSync(outShot, { recursive: true }); const dst = path.join(outShot, `${Date.now()}-${S.findings.length + 1}.png`); fs.copyFileSync(f, dst); S.findings.push({ kind, sev: require("../core/ux/checks").sevOf(kind), message: require("../core/ux/checks").KINDS[kind][1], screen: await screenName(), detail, persona: per.id, task: "ai: " + S.goal, shot: path.relative(path.join(project.botsDir(root), "reports", "ux"), dst) }); };
  async function look() {
    const view = await page.evaluate(() => { const s = window.__ux.snapshot(); const dialogs = [...document.querySelectorAll("[role=dialog], dialog[open], .modal-card")].filter((e) => e.getClientRects().length); const scope = dialogs[dialogs.length - 1]; const text = ((scope || document.body).innerText || "").replace(/\n{2,}/g, "\n").trim(); return { text: text.slice(0, 1800), controls: window.__ux.numbered(), dialog: !!scope }; });
    const f = await shot();
    S.lastLook = Date.now();
    const auto = checkScreen(await page.evaluate((c) => window.__ux.snapshot(c), cfg), per, ux, {}).filter((x) => x.sev === "fail").map((x) => "  (" + x.message + ")");
    return [`YOU ARE: ${per.label} — ${per.brief}`, `YOUR GOAL: ${S.goal}`, `SCREENSHOT: ${f}   ← look at it`, view.dialog ? "A WINDOW IS OPEN ON TOP OF THE SCREEN." : "", "WORDS ON SCREEN:", view.text.split("\n").map((l) => "  " + l.slice(0, 160)).slice(0, 40).join("\n"), "CONTROLS:", view.controls.map((c) => `  [${c.n}] ${c.disabled ? "(greyed out) " : ""}${c.field ? "(text field) " : ""}${c.label.slice(0, 70)}`).join("\n"), errors.length ? "THE PAGE SHOWED AN ERROR." : "", auto.length && process.env.PB_STRANGER_HINTS ? auto.join("\n") : "", "Before tapping: predict \"what you expect\". Then tap <n>."].filter(Boolean).join("\n");
  }
  const handlers = {
    look, async glance() { const f = await shot(); S.glance = { screen: await screenName(), shot: f }; return `GLANCE: ${f}\nLook at it for 3 seconds, then answer WITHOUT using look: answer "what is this screen for, and what would you tap?"`; },
    async predict(a) { S.predicted = a; return "Noted. Now tap."; },
    async tap(a) {
      if (!S.predicted) S.thoughts.push({ screen: await screenName(), text: "(tapped without predicting)" });
      S.hes.push((Date.now() - S.lastLook) / 1000);
      const t = /^\d+$/.test(a) ? await page.evaluate((i) => window.__ux.tapAt(+i), a) : await page.evaluate((x) => window.__ux.find(x), a);
      if (!t) return "There is no control " + a + ". Use look.";
      const before = await page.evaluate(() => window.__ux.hash());
      await page.mouse.click(t.x, t.y); S.taps++;
      await page.evaluate(() => window.__ux.settle(160, 3000));
      const after = await page.evaluate(() => window.__ux.hash());
      S.thoughts.push({ screen: await screenName(), text: `tapped "${t.label}"` + (S.predicted ? ` expecting: ${S.predicted}` : "") });
      S.lastPred = S.predicted; S.predicted = null;
      if (before === after) await finding("dead-tap", `"${t.label}" did nothing`);
      return (before === after ? "NOTHING SEEMED TO HAPPEN.\n\n" : "") + (await look()) + "\nDid that do what you predicted? Reply ok, or surprise \"what happened instead\".";
    },
    async type(n, txt) { const t = await page.evaluate((i) => window.__ux.tapAt(+i), n); if (!t || !t.field) return "Control " + n + " isn't a text field."; await page.mouse.click(t.x, t.y); await page.keyboard.press("Control+A").catch(() => {}); await page.keyboard.type(txt || ""); await page.evaluate(() => window.__ux.settle(120, 1500)); return "Typed.\n" + (await look()); },
    async choose(n, opt) { const ok = await page.evaluate(([i, o]) => { const t = window.__ux.tapAt(+i); const e = document.elementFromPoint(t.x, t.y); const s = e && e.closest("select"); if (!s) return false; const x = [...s.options].find((p) => p.textContent.toLowerCase().includes(o.toLowerCase())); if (!x) return false; s.value = x.value; s.dispatchEvent(new Event("change", { bubbles: true })); return true; }, [n, opt || ""]); return (ok ? "Chosen.\n" : "Couldn't choose that.\n") + (await look()); },
    async back() { await page.keyboard.press("Escape"); await page.waitForTimeout(200); return await look(); },
    async scroll(dir) { await page.mouse.wheel(0, dir === "up" ? -500 : 500); await page.waitForTimeout(200); return await look(); },
    async think(a) { S.thoughts.push({ screen: await screenName(), text: a }); return "Noted."; },
    async stuck(a) { S.stuck++; S.thoughts.push({ screen: await screenName(), text: "STUCK: " + a }); await finding("stuck", a); return "Noted. Try to find a way on, or end gave-up."; },
    async ok() { return "Good."; },
    async surprise(a) { S.surprises++; await finding("surprise", `Expected: ${S.lastPred || "?"} — got: ${a}`); return "Noted."; },
    async quiz() { const q = (ux.quiz || [])[S.q]; if (!q) return "No quiz questions (adapter ux.quiz)."; return `QUESTION ${S.q + 1}/${ux.quiz.length}: ${q.q}\nAnswer from what the app showed you: answer "…" (don't look it up).`; },
    async answer(a) {
      if (S.glance) { S.thoughts.push({ screen: S.glance.screen, text: "GLANCE: " + a }); S.glance = null; return "Noted. Now look."; }
      const q = (ux.quiz || [])[S.q]; if (!q) return "Nothing to answer.";
      const truth = String(await page.evaluate(typeof q.answer === "function" ? q.answer : `(${q.answer})()`).catch(() => "")).trim();
      const norm = (x) => x.toLowerCase().replace(/[^a-z0-9 ]/g, " ");
      const right = truth && (norm(a).includes(norm(truth)) || (truth.match(/\d+/g) || []).every((n) => a.includes(n)) && /\d/.test(truth));
      S.answers.push({ q: q.q, a, truth, right });
      if (!right) await finding("confusion", `Q: ${q.q} — answered "${a}", the app says "${truth}"`);
      S.q++;
      return (S.q < ux.quiz.length ? await handlers.quiz() : `Quiz done: ${S.answers.filter((x) => x.right).length}/${S.answers.length} right.`);
    },
    async explain(a) { S.teachBack = a; return "Noted."; },
    async critic(a) { S.critique.push({ screen: await screenName(), text: a }); return "Noted."; },
    async interrupt(kind) { if (kind === "reload") await page.reload({ waitUntil: "load" }); else if (kind === "week") { await page.clock.install({ time: new Date() }).catch(() => {}); await page.clock.fastForward("168:00:00").catch(() => {}); await page.reload({ waitUntil: "load" }); } else { await page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); }); } await page.evaluate(() => window.__ux.settle(200, 3000)); return "You were interrupted (" + kind + ") and came back.\n" + (await look()); },
    async end(how) {
      const out = path.join(project.botsDir(root), "reports", "ux-ai"); fs.mkdirSync(out, { recursive: true });
      const rec = { persona: per.label, goal: S.goal, at: S.at, done: how === "done", taps: S.taps, surprises: S.surprises, stuck: S.stuck, hesitation: S.hes.length ? +(S.hes.reduce((a, b) => a + b, 0) / S.hes.length).toFixed(1) : null, thoughts: S.thoughts, quiz: S.answers.length ? { right: S.answers.filter((x) => x.right).length, total: S.answers.length, answers: S.answers } : null, teachBack: S.teachBack, critique: S.critique, findings: S.findings };
      if (S.hes.length) S.hes.forEach((h, i) => { if (h > 60) rec.findings.push({ kind: "stuck", sev: "warn", message: "Long hesitation", screen: (S.thoughts[i] || {}).screen || "?", detail: `${Math.round(h)} s before tap ${i + 1}`, persona: per.id, task: "ai: " + S.goal }); });
      const f = path.join(out, `${S.at.replace(/[:.]/g, "-")}-${per.id}.json`); fs.writeFileSync(f, JSON.stringify(rec, null, 1));
      setTimeout(() => process.exit(0), 100);
      return `Session saved: ${path.relative(process.cwd(), f)} — ${rec.done ? "goal reached" : "gave up"} · ${S.taps} taps · ${S.surprises} surprises · ${S.stuck} stuck. It appears in the next "npx play-bots ux" report.`;
    },
    async quit() { setTimeout(() => process.exit(0), 50); return "bye"; },
  };
  let idle = setTimeout(() => process.exit(0), 30 * 60 * 1000);
  const srv = http.createServer((req, res) => {
    let d = ""; req.on("data", (c) => (d += c)); req.on("end", async () => {
      clearTimeout(idle); idle = setTimeout(() => process.exit(0), 30 * 60 * 1000);
      let out = "";
      try { const { argv } = JSON.parse(d); for (let i = 0; i < argv.length; i++) { const h = handlers[argv[i]]; if (!h) { out += `Unknown step "${argv[i]}". Steps: ${Object.keys(handlers).join(", ")}\n`; continue; } const n = h.length; const args = argv.slice(i + 1, i + 1 + n); i += n; out += (await h(...args)) + "\n"; } }
      catch (e) { out += "Driver error: " + e.message; }
      res.end(out);
    });
  });
  srv.listen(0, "127.0.0.1", () => fs.writeFileSync(FILE, JSON.stringify({ port: srv.address().port, pid: process.pid })));
  process.on("exit", () => { try { fs.unlinkSync(FILE); } catch (_) {} browser.close().catch(() => {}); server.close(); });
  return new Promise(() => {});
}

if (require.main === module) main().then((c) => { if (process.argv[2] !== "--daemon") process.exit(c || 0); });
module.exports = { main };
