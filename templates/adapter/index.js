/* {{GAME}} adapter for play-bots — everything about this game and this app.
   Starter version (from `play-bots init`): it already plays — a "wanderer" bot taps through the app
   and the core reports JS errors, dead ends and sideways scrolling. Grow it into real play:
     1. Tag your app's controls with data-bot="…" (readings as data-bot-* attributes).
     2. Write flows.js: how to do each thing (make a character, roll, rest, fight, advance…).
     3. List every rule the rulebook defines in `rules` below (the rules inventory), then write
        referee.js from the rulebook: work each result out from what is on screen, and report it
        with ctx.verify(bot, ruleId, findings) so the report shows which rules a run really checked.
     4. Replace playSession with your game's session: scenes, beats, fights, the end of a session.
     5. Add `mutants` (planted bugs) and run `npx play-bots mutate` to prove the referee catches them.
   Porting guide: node_modules/play-bots/README.md. In Claude Code: "port the play bots to this game". */
const F = require("./flows");
const ref = require("./referee");

const MODES = ["solo"];   // e.g. "solo", "p2-gm", "p3-co"; add "-tabs" modes with network(mode) for a phone each

module.exports = {
  name: "{{NAME}}",
  appRoot: ".",                 // the folder to serve, relative to the project root (e.g. "dist", "public")
  entry: "/index.html",         // the page to open
  viewport: { width: 390, height: 844 },
  blockRoutes: [],              // URL globs to block on one-device runs (e.g. "**/firebasejs/**" for a local-only run)
  modes: MODES,
  quickModes: MODES,            // what `play-bots run --quick` (and your CI) plays
  quick: { sessions: 1, scenes: 2, beats: 6 },
  full: { sessions: 3, scenes: 3, beats: 12 },
  modeLabel: (m) => ({ solo: "Solo (1 player)" }[m] || m),
  // Seats: [{ role: "player" | "gm", seat, device? }] — device = index into network(mode).devices.
  seats: (m) => [{ role: "player", seat: 1 }],
  // A phone each (optional): return { devices: ["GM's phone", "P1's phone"], rulesFile: "database.rules.json", sdk: "**/firebasejs/**" }
  network: (m) => null,

  // Device storage before the app boots (first load only): skip tutorials, set modes.
  initScript(m) {
    return `(() => { try { if (localStorage.getItem("bots.init")) return; localStorage.setItem("bots.init", "1"); } catch (_) {} })();`;
  },

  // The rules inventory: every number, table and procedure in the rulebook, one entry each, written
  // from the book (not from the referee). status: "checked" (a ctx.verify check exists) · "manual"
  // (GM judgement, flavour — say why) · "gap" (not checked yet — say why). The report shows coverage.
  rules: [
    // { id: "roll", rule: "A test succeeds on d20 ≤ skill", cite: "Core p. 12", status: "checked" },
  ],
  // Planted bugs (npx play-bots mutate): { id, rule, file, find, replace, modes? } — each must be caught.
  mutants: [],

  // The core's names → your tags (identity unless listed). "dialog-close" closes the top dialog.
  screenMap: { "dialog-close": { css: "[role=dialog] [aria-label*=lose i], dialog[open] [aria-label*=lose i], .modal-close" } },

  // What each play style looks for in this game (classes, stat order…).
  styleHints: { fighter: {}, caster: {}, cautious: {}, chaos: {} },

  async setup(ctx) {
    const p = ctx.bots.find((b) => b.role === "player");
    await ctx.act(p, "open the app", async () => { await F.wait(ctx, 300); });
  },

  async playSession(ctx, si) {
    const p = ctx.bots.find((b) => b.role === "player");
    for (let k = 0; k < ctx.opts.beats * ctx.opts.scenes; k++) await ctx.act(p, "wanders", () => F.wander(ctx, p));
  },

  async finish(ctx) {},

  // The story the bots wrote, for the report: [{ kind, text }]
  async story(ctx) { return []; },

  // Checked after every bot action: [{ type?, message, detail? }]
  async invariants(ctx) {
    const out = [];
    const wide = await ctx.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth).catch(() => 0);
    if (wide > 2) out.push({ message: `The page scrolls sideways (${wide}px)` });
    return out;
  },

  // The UX bots (npm run bots:ux): tasks a person does, by visible label, with budgets.
  // See node_modules/play-bots/README.md, "UX bots". Uncomment and adapt:
  // ux: {
  //   tasks: [{ id: "first-action", goal: "Do the first thing the game asks", budget: { taps: 5, seconds: 30 },
  //     async run(u) { await u.tap("Start", { result: true }); } }],
  //   jargon: [{ word: "initiative", plain: "turn order" }],
  //   result: ".result", nav: "nav", dialog: "[role=dialog]",
  // },

  // The AI player's driver (play-bots drive …): optional hooks, see node_modules/play-bots/lib/drive.js.
  drive: {
    // route: "() => location.hash.slice(1) || 'home'",
    // stateLines: "() => [ 'HP: ' + (document.querySelector('[data-bot=hp]')?.textContent || '?') ]",
    // verbs: { journal: { help: "the whole story", run: async ({ page }) => page.evaluate(() => …) } },
  },
};
