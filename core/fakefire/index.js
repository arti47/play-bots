/* bots/core/fakefire — a stand-in Firebase Realtime Database for bot runs where each player
   has their own device (browser tab). Game-neutral: any app on the Firebase v8 / compat SDK works.
     const hub = fakefire.createHub({ rulesFile, latency: [30, 90], seed });
     await fakefire.install(page, hub);   // before page.goto: swaps the SDK scripts for the stand-in
   The static server must pass requests to fakefire.handle (env.serve does). */
const fs = require("fs");
const path = require("path");
const { createHub, handle } = require("./hub");

const SHIM = fs.readFileSync(path.join(__dirname, "tree.js"), "utf8") + "\n" + fs.readFileSync(path.join(__dirname, "client.js"), "utf8");

// sdk: URL glob of the real SDK scripts; the first one that loads gets the stand-in, the rest are empty.
async function install(page, hub, { sdk = "**/firebasejs/**", offline = false } = {}) {
  await page.addInitScript(`window.__FAKEFIRE = ${JSON.stringify({ base: hub.base, trace: !!process.env.FAKEFIRE_TRACE })};`);
  let served = false;
  await page.route(sdk, (rt) => {
    const body = served ? "/* fakefire: covered by the stand-in */" : SHIM;
    served = true;
    rt.fulfill({ status: 200, contentType: "application/javascript", body });
  });
  page.on("framenavigated", (f) => { if (f === page.mainFrame()) served = false; });
  if (offline) await page.evaluate(() => window.__fakefire && window.__fakefire.setOnline(false)).catch(() => {});
}

// Devices' own view: is everything this page wrote acknowledged by the hub?
const deviceIdle = (page) => page.evaluate(() => !window.__fakefire || window.__fakefire.idle()).catch(() => true);
const setOnline = (page, on) => page.evaluate((v) => window.__fakefire && window.__fakefire.setOnline(v), on);

// Wait until the hub and every device are quiet: writes acknowledged, deliveries sent, and no new
// write for quietMs (apps often write a beat after a change — debounced saves, log lines).
async function settle(hub, pages, { timeout = 15000, quietMs = 900 } = {}) {
  const end = Date.now() + timeout;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  while (Date.now() < end) {
    await hub.idle(0);
    const all = await Promise.all(pages.map(deviceIdle));
    if (all.every(Boolean) && !hub.inflight) {
      const w = hub.stats.writes;
      await sleep(quietMs);
      if (!hub.inflight && hub.stats.writes === w && (await Promise.all(pages.map(deviceIdle))).every(Boolean)) return true;
      continue;
    }
    await sleep(40);
  }
  return false;
}

module.exports = { createHub, handle, install, settle, setOnline, deviceIdle };
