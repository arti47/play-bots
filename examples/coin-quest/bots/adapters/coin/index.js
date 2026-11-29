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

async function roll(ctx, bot) {
  if (!(await ctx.need(bot, "roll-go", null, "Roll:"))) return;
  const res = await ctx.screen.read("roll-result");
  if (!res) return ctx.find("stall", "Pressed Roll but no result appeared", "", bot);
  for (const f of referee(res)) await ctx.find(f.type, f.message, f.detail, bot);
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
  network: (m) => (m.includes("-tabs") ? { devices: ["P1's phone", "P2's phone"], rulesFile: "database.rules.json", sdk: "**/firebasejs/**", latency: [20, 60] } : null),
  // The modular mode imports the v9+ SDK (firebase-app.js, …): fakefire serves an ES module per file.
  initScript: (m) => (m.endsWith("-modular") ? `(() => { try { localStorage.setItem("coin.sdk", "modular"); } catch (_) {} })();` : ""),
  screenMap: {},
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
    return r && (num(r.roll) < 1 || num(r.roll) > 20) ? [{ message: `A d20 showed ${r.roll}` }] : [];
  },

  drive: {
    stateLines: "() => [...document.querySelectorAll('[data-bot=log-entry]')].slice(-5).map((e) => '  · ' + e.textContent)",
    verbs: { journal: { help: "the whole story", run: async ({ page }) => page.evaluate(() => [...document.querySelectorAll("[data-bot=log-entry]")].map((e) => "· " + e.textContent).join("\n") || "(empty)") } },
  },
};
