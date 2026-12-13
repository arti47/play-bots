/* Coin Quest adapter — the smallest complete play-bots adapter: modes and seats, a session script,
   a rules referee, an invariant, a phone-each mode with a cross-device check, and drive hooks.
   Run it from examples/coin-quest:  npx play-bots run --quick */
const num = (v) => (v === undefined || v === "" ? null : Number(v));

// Referee, from the "rulebook": success = roll ≤ skill.
const referee = (r) => {
  const roll = num(r.roll), target = num(r.target);
  const want = roll <= target ? "success" : "failure";
  return r.outcome === want ? [] : [{ type: "rules", message: `Rolled ${roll} vs ${target}: the app says ${r.outcome}, the rules say ${want}` }];
};

// One roll through the screen, for the rules checks.
async function coinRoll(u) { await u.tap("roll-go"); return u.read("roll-result"); }

async function roll(ctx, bot) {
  if (!(await ctx.need(bot, "roll-go", null, "Roll:"))) return;
  const res = await ctx.screen.read("roll-result");
  if (!res) return ctx.find("stall", "Pressed Roll but no result appeared", "", bot);
  await ctx.verify(bot, "roll-under", referee(res));   // counts toward rules coverage
}

module.exports = {
  name: "Coin Quest",
  appRoot: ".",
  entry: "/index.html",
  blockRoutes: ["**/firebasejs/**"],          // one device: no Firebase, the app keeps its log locally
  modes: ["solo", "p2-tabs", "p2-tabs-modular"],     // new modes go at the end (seeds)
  quickModes: ["solo", "p2-tabs", "p2-tabs-modular"],
  quick: { sessions: 1, beats: 3 },
  full: { sessions: 2, beats: 6 },
  modeLabel: (m) => (m === "solo" ? "Solo" : m.endsWith("-modular") ? "2 players · a phone each · modular SDK" : "2 players · a phone each"),
  seats: (m) => (!m.includes("-tabs") ? [{ role: "player", seat: 1 }] : [{ role: "player", seat: 1, device: 0 }, { role: "player", seat: 2, device: 1 }]),
  network: (m) => (m.includes("-tabs") ? { devices: ["P1's phone", "P2's phone"], rulesFile: "database.rules.json", sdk: "**/firebasejs/**", latency: [20, 60], public: ["^/log"] } : null),   // public: the story is open to every signed-in player (run --chaos: the stranger may read it)
  // The modular mode imports the v9+ SDK (firebase-app.js, …): fakefire serves an ES module per file.
  initScript: (m) => (m.endsWith("-modular") ? `(() => { try { localStorage.setItem("coin.sdk", "modular"); } catch (_) {} })();` : ""),
  screenMap: {},
  // The rules inventory: every rule the game's book defines, and whether the referee checks it.
  rules: [
    { id: "roll-under", rule: "Roll a d20: at or under the skill (10) succeeds", cite: "Coin Quest rules §1, p. 1", status: "checked" },
    { id: "d20-range", rule: "A d20 shows 1–20", cite: "§1, p. 1", status: "checked" },
    { id: "coin-flavour", rule: "Describe what the coin does", cite: "§2", status: "manual", why: "Narration — no number to check" },
  ],
  // Planted bugs: each must be caught by a referee check (npx play-bots mutate).
  mutants: [
    { id: "roll-over", rule: "roll-under", file: "index.html", find: "ok = roll <= level", replace: "ok = roll > level", modes: ["solo"] },
  ],
  styleHints: {},

  async setup(ctx) {},

  async playSession(ctx) {
    const players = ctx.bots.filter((b) => b.role === "player");
    for (let k = 0; k < ctx.opts.beats; k++) {
      // Everyone at once, each on their own device (one device: ctx.on(bot) is the same view).
      await Promise.all(players.map((p) => ctx.act(p, "rolls", (c) => roll(c, p))));
    }
    if (ctx.networked) {
      await ctx.settle();
      const counts = await Promise.all(ctx.devices.map((d) => ctx.on(ctx.bots.find((b) => b.device === d)).screen.count("log-entry")));
      if (new Set(counts).size > 1) await ctx.find("consistency", `The phones show different story lengths: ${counts.join(" vs ")}`);
      if (counts[0] !== players.length * ctx.opts.beats * (ctx.mem.session || 1)) await ctx.find("sync", `Expected ${players.length * ctx.opts.beats * (ctx.mem.session || 1)} story lines, the phones show ${counts.join(", ")}`);
    }
  },

  async story(ctx) { return (await ctx.screen.all("log-entry")).map((e) => ({ kind: "roll", text: e.text })); },

  async invariants(ctx) {
    const r = await ctx.screen.read("roll-result");
    if (!r) return [];
    await ctx.verify(null, "d20-range", num(r.roll) < 1 || num(r.roll) > 20 ? [{ type: "invariant", message: `A d20 showed ${r.roll}` }] : []);
    return [];
  },

  // Rules checks (npx play-bots rules), written from the "rulebook": dice fairness through the Roll
  // button, worked examples and edge values with set dice, random rolls, and planted number changes.
  rulebook: {
    setDice: "(list) => { window.__coinDice = list.map(([sides, v]) => v); }",
    dice: [
      { id: "d20-fair", rule: "d20-range", roll: (u) => coinRoll(u), value: (r) => +r.roll, expect: { faces: 20 } },
      { id: "success-rate", rule: "roll-under", roll: (u) => coinRoll(u), expect: { p: (r) => +r.target / 20, hit: (r) => r.outcome === "success" } },
    ],
    cases: [
      { id: "example-3", kind: "example", rule: "roll-under", cite: "Coin Quest rules §1, example", dice: [[20, 3]], run: (u) => coinRoll(u), expect: (r) => (r.outcome === "success" ? [] : [`3 vs 10 should succeed, the app says ${r.outcome}`]) },
      { id: "roll-equals-skill", kind: "edge", rule: "roll-under", cite: "Coin Quest rules §1", dice: [[20, 10]], run: (u) => coinRoll(u), expect: (r) => (r.outcome === "success" ? [] : [`10 vs 10 should succeed, the app says ${r.outcome}`]) },
      { id: "one-over", kind: "edge", rule: "roll-under", cite: "Coin Quest rules §1", dice: [[20, 11]], run: (u) => coinRoll(u), expect: (r) => (r.outcome === "failure" ? [] : [`11 vs 10 should fail, the app says ${r.outcome}`]) },
    ],
    random: [{ id: "any-roll", rule: "d20-range", count: 20, make: (u) => coinRoll(u), check: (r) => (+r.roll >= 1 && +r.roll <= 20 ? [] : [`a d20 showed ${r.roll}`]) }],
    data: [{ file: "index.html", pattern: "const level = (\\d+)", count: 1 }],
  },

  // UI checks (npx play-bots ui): every screen as approved pictures, odd screens, longer text, consistency.
  ui: {
    screens: [
      { name: "Start", async open() {} },
      { name: "After a roll", async open(u) { await u.eval(() => { window.__coinDice = [7]; }); await u.tap("roll-go"); } },
    ],
  },

  // The UX bots (npx play-bots ux): tasks a person does, with budgets; words a newcomer won't know.
  ux: {
    tasks: [
      { id: "first-roll", goal: "Make your first roll and see what happened", budget: { taps: 2, seconds: 8 },
        async run(u) { await u.tap("Roll", { result: true }); await u.expect("[data-bot=roll-result]:not([hidden])", "A roll shows its result"); } },
      { id: "three-rolls", goal: "Roll three times and read the story", budget: { taps: 4, seconds: 12 },
        async run(u) { for (let i = 0; i < 3; i++) await u.tap("Roll", { result: true }); await u.expect("[data-bot=log-entry]", "The story shows the rolls"); } },
    ],
    jargon: [{ word: "d20", plain: "a twenty-sided die" }],
    // The rulebook's own words: what the app must not call them.
    terms: [{ use: "skill", not: ["ability score"] }, { use: "story", not: ["quest log"] }],
    result: "[data-bot=roll-result]",
    screens: ["Coin Quest"],
    quiz: [{ q: "What number do you need to roll to succeed?", answer: "() => 'equal or under ' + document.getElementById('skill').textContent" }],
  },

  drive: {
    stateLines: "() => [...document.querySelectorAll('[data-bot=log-entry]')].slice(-5).map((e) => '  · ' + e.textContent)",
    verbs: { journal: { help: "the whole story", run: async ({ page }) => page.evaluate(() => [...document.querySelectorAll("[data-bot=log-entry]")].map((e) => "· " + e.textContent).join("\n") || "(empty)") } },
  },
};
