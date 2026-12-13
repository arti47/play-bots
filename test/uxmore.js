/* Self-test for stage-4 UX checks (1.7.0) on a tiny app with planted problems: the learning curve
   (each task three times), interruptions (a phone call that wipes saved data), keyboard only (a
   control Tab never reaches), voice control (a name without the words shown), the rulebook's words
   (a word the rules don't use) — and trends (history lines, what got worse). */
const fs = require("fs");
const os = require("os");
const path = require("path");

const APP = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fixture</title>
<style>body{font:16px sans-serif;margin:0;padding:16px}button,[role=button]{display:inline-block;padding:12px 18px;margin:6px;border:1px solid #333;background:#06c;color:#fff;font:inherit}</style></head>
<body><main><h1>Dice</h1><p>Pick your race, then roll.</p>
<button id="roll" aria-label="Throw the die">Roll</button> <span role="button" id="secret">Secret</span>
<p id="out" class="result"></p></main><script>
let n = +(localStorage.getItem("rolls") || 0);
document.getElementById("roll").onclick = () => { n++; localStorage.setItem("rolls", String(n)); document.getElementById("out").textContent = "Rolled " + n + " times"; };
document.getElementById("secret").onclick = () => { document.getElementById("out").textContent = "Found it"; };
// Planted bug: going to the background wipes the saved rolls.
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") localStorage.removeItem("rolls"); });
</script></body></html>`;

const ADAPTER = `module.exports = {
  name: "Fixture", entry: "/index.html", modes: ["solo"], quickModes: ["solo"],
  ux: {
    tasks: [
      { id: "roll", goal: "Roll twice", budget: { taps: 4, seconds: 20 }, async run(u) { await u.tap("Roll"); await u.tap("Roll"); await u.expect("Rolled", "The roll shows"); } },
      { id: "secret", goal: "Find the secret", budget: { taps: 3, seconds: 20 }, async run(u) { await u.tap("Secret"); await u.expect("Found it", "It shows"); } },
    ],
    terms: [{ use: "kin", not: ["race"] }],
    result: ".result", interruptTasks: 1,
  },
};`;

module.exports = async function uxmore({ ok, eq, quietly }) {
  const UX = require("../lib/ux");
  const T = require("../lib/trends");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "pb-uxm-"));
  fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: "fx", private: true }));
  fs.writeFileSync(path.join(d, "index.html"), APP);
  fs.mkdirSync(path.join(d, "bots/adapters/fx"), { recursive: true });
  fs.writeFileSync(path.join(d, "bots/adapters/fx/index.js"), ADAPTER);
  const code = await quietly(() => UX.main(["--root", d, "--personas", "newbie,keyboard,voice", "--no-axe", "--no-update-check", "--quiet"]));
  const R = JSON.parse(fs.readFileSync(path.join(d, "bots/reports/ux/results.json"), "utf8"));
  const all = R.runs.flatMap((r) => r.findings).concat(R.extra);
  const has = (kind, persona, re) => all.some((f) => f.kind === kind && (!persona || f.persona === persona) && (!re || re.test(f.detail || "")));
  const nb = R.runs.find((r) => r.persona === "newbie" && r.task === "roll");
  ok("ux: the newbie does each task three times (learning curve)", nb && nb.attempts.length === 3 && nb.attempts.every((a) => a.done && a.taps === 2), JSON.stringify(nb && nb.attempts));
  ok("ux: the report has a learning-curve table", /Learning curve/.test(fs.readFileSync(path.join(d, "bots/reports/ux/index.html"), "utf8")));
  ok("ux: a phone call that wipes saved data is lost work", has("lost-work", null, /call/) && R.interrupts.some((x) => x.kind === "call" && x.lostWork), JSON.stringify(R.interrupts.map((x) => [x.kind, x.lostWork, x.done])));
  // (A reload hides the page too, so the planted bug wipes the data there as well — as it would on a phone.)
  ok("ux: turning the phone and losing the connection keep the data and carry on", R.interrupts.filter((x) => x.kind === "rotate" || x.kind === "offline").every((x) => !x.lostWork && x.done), JSON.stringify(R.interrupts));
  ok("ux: a control Tab never reaches fails for the keyboard player", code === 1 && has("not-keyboard", "keyboard", /Secret/));
  ok("ux: the keyboard player reaches a real button", R.runs.find((r) => r.persona === "keyboard" && r.task === "roll").metrics.done && !has("not-keyboard", "keyboard", /Roll|Throw/));
  ok("ux: a name without the words shown is a voice-control finding", has("label-not-in-name", "voice", /Roll/) && !has("label-not-in-name", "newbie"));
  ok("ux: a word the rulebook doesn't use is caught", has("off-book", null, /"race" — the rulebook says "kin"/));
  ok("ux: history goes to bots/history/ux.json (committed) with flat numbers", (() => { try { const h = JSON.parse(fs.readFileSync(path.join(d, "bots/history/ux.json"), "utf8")); return h.length === 1 && typeof h[0]["taps:roll"] === "number" && typeof h[0]["ease:newbie"] === "number"; } catch (_) { return false; } })());

  // Trends: a line per run; what got worse; neutral counts and small time changes aren't "worse".
  eq("trends: the first line has nothing to compare", T.record(d, "demo", { fails: 0, ease: 90, loadMs: 1000, modes: 3 }), []);
  eq("trends: worse = more fails, lower ease, 10%+ slower", T.record(d, "demo", { fails: 2, ease: 80, loadMs: 1500, modes: 5 }).map((x) => x.k), ["fails", "ease", "loadMs"]);
  eq("trends: a 5% time change and fewer fails aren't worse", T.record(d, "demo", { fails: 1, ease: 80, loadMs: 1560, modes: 5 }), []);
  const tc = await quietly(() => T.main(["--root", d, "--strict"]));
  ok("trends: the page draws every part; --strict passes when nothing got worse", tc === 0 && /demo/.test(fs.readFileSync(path.join(d, "bots/reports/trends/index.html"), "utf8")) && /ux/.test(fs.readFileSync(path.join(d, "bots/reports/trends/index.html"), "utf8")));
};
