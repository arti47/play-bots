/* Self-test for the UI checks (1.6.0): a tiny app with known problems — pictures new, approved,
   unchanged, changed (with a difference picture) and re-approved; a screen that won't open; a
   panel that overflows on a small phone; a label cut off only with longer text; the same button
   looking different on two screens; two nearly identical colours; a picture of a screen no longer listed. */
const fs = require("fs");
const os = require("os");
const path = require("path");

const APP = (accent) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fixture</title>
<style>body{margin:0;font:16px sans-serif;color:#333333;background:#fff}.panel{border:1px solid #999;margin:8px;padding:8px}
.wide{width:330px;white-space:nowrap;background:#ccc}.go{display:inline-block;width:70px;white-space:nowrap;overflow:hidden}
.save{font:inherit;padding:6px 10px}#b .save{background:${accent};color:#fff;border-radius:12px;border:0}.near{color:#343434}</style></head>
<body><main id="m"></main><script>
function show(k){document.getElementById("m").innerHTML=k==="b"?'<div id="b"><h1>Screen B</h1><button class="save">Save</button><p class="near">Nearly the same grey.</p></div>'
:'<div id="a"><h1>Screen A</h1><div class="panel"><div class="wide">A row of words</div></div><button class="go">Go now</button> <button class="save">Save</button></div>';}
show("a");</script></body></html>`;

const ADAPTER = `module.exports = {
  name: "Fixture", entry: "/index.html", modes: ["solo"], quickModes: ["solo"],
  ui: { screens: [
    { name: "Screen A", async open() {} },
    { name: "Screen B", async open(u) { await u.eval(() => show("b")); } },
    { name: "Broken", async open(u) { await u.tap("not-there"); } },
  ] },
};`;

module.exports = async function uicheck({ ok, quietly }) {
  const UI = require("../lib/ui");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "pb-ui-"));
  fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: "fx", private: true }));
  fs.writeFileSync(path.join(d, "index.html"), APP("#a00"));
  fs.mkdirSync(path.join(d, "bots/adapters/fx"), { recursive: true });
  fs.writeFileSync(path.join(d, "bots/adapters/fx/index.js"), ADAPTER);
  const res = () => JSON.parse(fs.readFileSync(path.join(d, "bots/reports/ui/results.json"), "utf8"));
  const has = (r, kind, re) => r.findings.some((f) => f.kind === kind && (!re || re.test(f.where + " " + f.detail)));
  const appr = path.join(d, "bots/approved/ui");

  // First run: nothing approved yet, a screen that won't open, layout problems, consistency.
  let code = await quietly(() => UI.main(["--root", d, "--quiet"]));
  let r = res();
  ok("ui: new screens have no approved picture (fails)", code === 1 && r.fresh === 8 && has(r, "picture-new"), JSON.stringify([code, r.fresh]));
  ok("ui: a screen that won't open fails", has(r, "open-failed", /Broken/));
  ok("ui: a panel too wide for a small phone is caught there only", has(r, "poke", /Screen A.*small/) && !has(r, "poke", /phone/), JSON.stringify(r.findings.filter((f) => f.kind === "poke" || f.kind === "overflow").map((f) => f.where)));
  ok("ui: a label cut off only with longer text is caught", has(r, "cut", /longer text/) && !r.findings.some((f) => f.kind === "cut" && !/longer text/.test(f.where)), JSON.stringify(r.findings.filter((f) => f.kind === "cut").map((f) => f.where)));
  ok("ui: the same button looking different on two screens is noted", has(r, "look-varies", /Save/));
  ok("ui: two nearly identical colours are noted", has(r, "near-colours", /#333333.*#343434|#343434.*#333333/));

  // Approve all, then the same app passes; the pictures are stable run to run.
  code = await quietly(() => UI.main(["--root", d, "--approve", "--quiet", "--only", "pictures"]));
  ok("ui: --approve takes every picture", fs.readdirSync(appr).length === 8 && res().approved === 8);
  code = await quietly(() => UI.main(["--root", d, "--quiet", "--only", "pictures", "--screens", "Screen"]));
  r = res();
  ok("ui: unchanged screens match their approved pictures", code === 0 && r.same === 8, JSON.stringify([code, r.same, r.changed]));

  // A changed colour on screen B: changed pictures fail with a difference picture; approving one screen clears it.
  fs.writeFileSync(path.join(d, "index.html"), APP("#06c"));
  code = await quietly(() => UI.main(["--root", d, "--quiet", "--only", "pictures", "--screens", "Screen"]));
  r = res();
  ok("ui: a changed look fails, only on the screen that changed", code === 1 && r.changed === 4 && r.findings.filter((f) => f.kind === "picture-changed").every((f) => /Screen B/.test(f.where)), JSON.stringify([code, r.changed]));
  ok("ui: the report has a difference picture", fs.readdirSync(path.join(d, "bots/reports/ui/diff")).length === 4 && /Pictures to look at/.test(fs.readFileSync(path.join(d, "bots/reports/ui/index.html"), "utf8")));
  code = await quietly(() => UI.main(["--root", d, "--quiet", "--only", "pictures", "--screens", "Screen", "--approve", "Screen B"]));
  code = await quietly(() => UI.main(["--root", d, "--quiet", "--only", "pictures", "--screens", "Screen"]));
  ok("ui: --approve <screen> takes the new look", code === 0 && res().same === 8);

  // A picture of a screen the adapter no longer lists is noted (and removed by a full approve).
  fs.copyFileSync(path.join(appr, "screen-a.light.phone.png"), path.join(appr, "gone.light.phone.png"));
  await quietly(() => UI.main(["--root", d, "--quiet", "--only", "pictures", "--screens", "Screen"]));
  ok("ui: an approved picture of a screen no longer listed is noted", has(res(), "picture-stale", /gone/));
};
