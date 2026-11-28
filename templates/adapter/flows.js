/* {{GAME}} flows — how a bot does each thing in this app, through the screen map (taps and reads
   only, never the app's own code). The session script in index.js strings these together.
   Starter: wander() taps a random visible control so the core can catch crashes and dead ends.
   Replace it with real flows as you tag the app, e.g.:
     async function roll(ctx, bot, skill) {
       await ctx.need(bot, "skill-tile", { where: { name: skill } }, "Roll:");
       await ctx.need(bot, "roll-go", null, "Roll:");
       const res = await ctx.screen.read("roll-result");          // data-bot="roll-result" data-bot-roll="7" data-bot-target="12"
       for (const f of require("./referee").roll(res)) await ctx.find(f.type, f.message, f.detail, bot);
     }                                                                                             */
const wait = (ctx, ms = 120) => ctx.page.waitForTimeout(ms);

// Tap one visible, enabled control at random (tagged ones first); close stray dialogs now and then.
async function wander(ctx, bot) {
  const r = ctx.rng;
  if (r.chance(0.25) && (await ctx.screen.closeDialogs(2))) return;
  const picked = await ctx.page.evaluate((seed) => {
    const vis = (e) => e.getClientRects().length && !e.closest("[hidden]") && !e.disabled;
    const tagged = [...document.querySelectorAll("[data-bot]")].filter((e) => vis(e) && /^(BUTTON|A|SUMMARY)$/.test(e.tagName));
    const any = [...document.querySelectorAll("button, a[href^='#'], [role=button], summary")].filter(vis);
    const pool = tagged.length ? tagged : any;
    if (!pool.length) return null;
    const e = pool[Math.floor(seed * pool.length)];
    const label = (e.getAttribute("data-bot") || e.getAttribute("aria-label") || e.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40);
    e.click();
    return label;
  }, r.next());
  if (picked === null) await ctx.find("stall", "Nothing to tap on this screen", "", bot);
  else ctx.log(bot, `tapped "${picked}"`);
  await wait(ctx, 150);
}

module.exports = { wait, wander };
