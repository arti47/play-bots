/* lib/drive.js — the AI player's driver (npx play-bots drive …): one beat per call, state on disk
   between calls. A person (or the solo-rpg-playtester agent) presses controls by their VISIBLE
   LABEL; the game state is printed the way a player sees it. Works for any mode the adapter
   offers on one device (solo, or a seated table passing the phone).

     play-bots drive new <mode> [seed]     a fresh table: the adapter's setup seats it and makes the characters
     play-bots drive state                 what a player can see now
     play-bots drive do "<label>" …        press the visible control with this label (the top dialog first)
     play-bots drive choose "<option>"     pick an option in a picker (dialog first)
     play-bots drive type "<text>"         fill the first empty text field (dialog first)
     play-bots drive <verb> ["<arg>"]      the adapter's own steps (e.g. as, screen, write, journal)
   Steps chain in one call: do "Fight" choose "Fox" do "Start the fight".
   State: bots/.drive/state.json (device storage + mode + seed + where you were).

   Adapter hooks (all optional), adapter.drive = {
     selectors: { dialog, dialogBody, dialogTitle, screen, toast },   CSS; the defaults suit most apps
     route:      "() => …"       page-side function source: the current screen's name
     goRoute:    "(r) => …"      page-side function source: go back to that screen after a reload
     stateLines: "() => [...]"   page-side function source: the game lines `state` prints (who plays, HP, clock…)
     verbs: { name: { arg: true|false, help: "…", run: async ({ page, arg, say, press }) => "result" } }
   } */
const fs = require("fs");
const path = require("path");
const { serve, launch } = require("../core/env");
const { preparePage, makeContext } = require("../core/runner");
const project = require("./project");

const DEFAULT_SEL = { dialog: "[role=dialog], dialog[open], .modal-card", dialogBody: ".modal-body", dialogTitle: "h1, h2, h3", screen: "#screen, main, body", toast: ".toast, [role=status]" };

const helpers = (sel, stateLines) => `
window.__drv = {
  sel: ${JSON.stringify(sel)},
  vis: (e) => e && e.getClientRects().length && !e.closest("[hidden]"),
  dialogs() { return [...document.querySelectorAll(this.sel.dialog)].filter((e) => this.vis(e)); },
  scope() { const ms = this.dialogs(); return ms.length ? ms[ms.length - 1] : document; },
  screen() { for (const s of this.sel.screen.split(",")) { const e = document.querySelector(s.trim()); if (e) return e; } return document.body; },
  label: (e) => (e.getAttribute("aria-label") || e.textContent || e.value || "").replace(/\\s+/g, " ").trim(),
  controls(root) { return [...root.querySelectorAll("button, a[href], [role=button], summary, input[type=checkbox], [role=tab]")].filter((e) => this.vis(e)); },
  press(text) {
    const want = text.toLowerCase();
    for (const root of [this.scope(), document]) {
      const cs = this.controls(root).filter((e) => !e.disabled);
      const hit = cs.find((e) => this.label(e).toLowerCase() === want) || cs.find((e) => this.label(e).toLowerCase().startsWith(want)) || cs.find((e) => this.label(e).toLowerCase().includes(want));
      if (hit) { hit.scrollIntoView({ block: "center" }); hit.click(); return "pressed: " + this.label(hit).slice(0, 60); }
    }
    const off = [...document.querySelectorAll("button")].filter((e) => this.vis(e) && e.disabled && this.label(e).toLowerCase().includes(want));
    return off.length ? "DISABLED: " + this.label(off[0]).slice(0, 60) : "NOT FOUND: " + text;
  },
  choose(text) {
    const want = text.toLowerCase();
    for (const root of [this.scope(), document]) for (const s of [...root.querySelectorAll("select")].filter((e) => this.vis(e))) {
      const o = [...s.options].find((x) => x.textContent.trim().toLowerCase() === want) || [...s.options].find((x) => x.textContent.toLowerCase().includes(want));
      if (o) { s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true })); return "chose: " + o.textContent.trim(); }
    }
    return this.press(text);
  },
  type(text) {
    for (const root of [this.scope(), document]) {
      const f = [...root.querySelectorAll("input[type=text], input:not([type]), input[type=number], textarea")].filter((e) => this.vis(e));
      const t = f.find((e) => !e.value) || f[0];
      if (t) { t.value = text; t.dispatchEvent(new Event("input", { bubbles: true })); t.dispatchEvent(new Event("change", { bubbles: true })); return "typed into: " + (t.placeholder || t.id || "field"); }
    }
    return "NO TEXT FIELD";
  },
  state(route) {
    const out = [];
    out.push("SCREEN: " + (route || "?"));
    try { out.push(...((${stateLines || "() => []"})() || [])); } catch (e) { out.push("(state lines failed: " + e.message + ")"); }
    const toasts = [...document.querySelectorAll(this.sel.toast)].filter((e) => this.vis(e)).map((t) => t.textContent.trim()).filter(Boolean); if (toasts.length) out.push("NOTICE: " + toasts.join(" | "));
    const ms = this.dialogs();
    if (ms.length) {
      const m = ms[ms.length - 1];
      out.push("DIALOG: " + ((m.querySelector(this.sel.dialogTitle) || {}).textContent || "").trim());
      const txt = (m.querySelector(this.sel.dialogBody) || m).innerText.replace(/\\n{2,}/g, "\\n").trim().split("\\n").slice(0, 14).map((l) => "  " + l.slice(0, 140));
      out.push(...txt);
      for (const s of [...m.querySelectorAll("select")].filter((e) => this.vis(e))) out.push("  PICKER: " + [...s.options].map((o) => o.textContent.trim()).slice(0, 30).join(" | "));
      out.push("  CONTROLS: " + this.controls(m).map((e) => (e.disabled ? "(" : "[") + this.label(e).slice(0, 40) + (e.disabled ? ")" : "]")).join(" "));
    } else {
      const sc = this.screen();
      out.push("CONTROLS: " + this.controls(sc).map((e) => (e.disabled ? "(" : "[") + this.label(e).slice(0, 40) + (e.disabled ? ")" : "]")).slice(0, 60).join(" "));
      for (const s of [...sc.querySelectorAll("select")].filter((e) => this.vis(e))) out.push("PICKER: " + [...s.options].map((o) => o.textContent.trim()).slice(0, 20).join(" | "));
    }
    return out.join("\\n");
  },
};`;

function pull(argv, flag) { const i = argv.indexOf(flag); if (i < 0) return [argv, null]; return [argv.filter((_, k) => k !== i && k !== i + 1), argv[i + 1]]; }

async function main(argvIn = process.argv.slice(2), opts = {}) {
  let [argv, game] = pull(argvIn, "--game");
  let rootOpt; [argv, rootOpt] = pull(argv, "--root");
  const root = project.findRoot(rootOpt || opts.root || process.cwd());
  const adapter = project.loadAdapter(root, game || process.env.BOTS_GAME);
  const D = adapter.drive || {};
  const verbs = D.verbs || {};
  const DIR = path.join(project.botsDir(root), ".drive");
  const FILE = path.join(DIR, "state.json");
  const load = () => { try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (_) { return null; } };
  const save = (s) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(s)); };
  const say = (s) => console.log(s);
  const cmd = argv[0];
  if (!cmd || cmd === "help") {
    say(fs.readFileSync(__filename, "utf8").split("Adapter hooks")[0].replace(/^\/\*\s*/, "").trimEnd());
    const extra = Object.entries(verbs).map(([k, v]) => `     play-bots drive ${k}${v.arg ? ' "<arg>"' : ""}   ${v.help || ""}`);
    if (extra.length) say("\n   This game's own steps:\n" + extra.join("\n"));
    say("\n   Modes: " + adapter.modes.join(", "));
    return 0;
  }
  let st = load();
  if (cmd === "new") {
    const mode = argv[1] || adapter.modes[0], seed = parseInt(argv[2] || "1", 10);
    if (!adapter.modes.includes(mode)) { console.error("Modes: " + adapter.modes.join(", ")); return 2; }
    if (adapter.network && adapter.network(mode)) { console.error(`"${mode}" needs a device per seat; the driver plays one device. Pick a one-device mode.`); return 2; }
    st = { mode, seed, n: 0, storage: null };
  }
  if (!st) { console.error("No table yet: play-bots drive new <mode> [seed]"); return 2; }
  const { server, url } = await serve(project.appRoot(root, adapter));
  const browser = await launch();
  let code = 0;
  try {
    st.n++;
    const restore = st.storage ? `(() => { if (sessionStorage.getItem("drv.restored")) return; sessionStorage.setItem("drv.restored", "1"); const s = ${JSON.stringify(st.storage)}; localStorage.clear(); for (const k in s) localStorage.setItem(k, s[k]); })();` : null;
    // Each call gets its own dice stream (seed + call number) so a replayed beat rolls the same.
    const { page, pageErrors } = await preparePage(browser, adapter, st.mode, st.seed * 1000 + st.n, restore);
    await page.addInitScript(helpers({ ...DEFAULT_SEL, ...(D.selectors || {}) }, D.stateLines));
    await page.goto(url + (adapter.entry || "/index.html"), { waitUntil: "networkidle" });
    await page.waitForTimeout(300);
    const press = (t) => page.evaluate((x) => window.__drv.press(x), t);
    if (cmd !== "new" && st.route && D.goRoute) { await page.evaluate(`(${D.goRoute})(${JSON.stringify(st.route)})`).catch(() => {}); await page.waitForTimeout(250); }
    if (cmd === "new") {
      const { ctx, findings } = makeContext({ devices: [{ name: "device", page, pageErrors }], adapter, mode: st.mode, seed: st.seed, opts: adapter.quick || {}, outDir: DIR });
      await adapter.setup(ctx);
      say(`New ${adapter.modeLabel ? adapter.modeLabel(st.mode) : st.mode} table (seed ${st.seed}). Seats: ` + ctx.bots.map((b) => `${b.name}${b.mem.heroName ? " = " + b.mem.heroName : ""}`).join(", "));
      findings.filter((f) => f.type !== "note").forEach((f) => say(`⚑ ${f.type}: ${f.message}`));
    } else {
      for (let i = 0; i < argv.length; i++) {
        const verb = argv[i];
        const v = verbs[verb];
        const arg = ["do", "choose", "type"].includes(verb) || (v && v.arg) ? argv[++i] : undefined;
        if (verb === "do") say(await press(arg));
        else if (verb === "choose") say(await page.evaluate((t) => window.__drv.choose(t), arg));
        else if (verb === "type") say(await page.evaluate((t) => window.__drv.type(t), arg));
        else if (v) { const r = await v.run({ page, arg, say, press }); if (r) say(r); }
        else if (verb !== "state") { say("Unknown step: " + verb + (Object.keys(verbs).length ? ` (this game adds: ${Object.keys(verbs).join(", ")})` : "")); code = 2; }
        await page.waitForTimeout(250);
      }
    }
    await page.waitForTimeout(200);
    st.route = D.route ? await page.evaluate(`(${D.route})()`).catch(() => null) : null;
    say("\n" + (await page.evaluate((r) => window.__drv.state(r), st.route)));
    if (pageErrors.length) { say("\n⚑ JS ERRORS: " + pageErrors.join(" | ")); code = 1; }
    st.storage = await page.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; });
    save(st);
  } finally { await browser.close(); server.close(); }
  return code;
}

module.exports = { main };
