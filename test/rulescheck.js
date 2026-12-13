/* Self-test for the rules checks (1.5.0): the statistics, the demo's rulebook block passing, and
   planted rules bugs caught — a die that never shows 20, a roll equal to the skill that fails. */
const fs = require("fs");
const os = require("os");
const path = require("path");

module.exports = async function rulescheck({ ok, eq, quietly, DEMO }) {
  const R = require("../lib/rules");
  const { rng } = require("../core/rng");
  const r = rng(7);
  const fair = Array.from({ length: 2000 }, () => r.int(1, 20));
  const biased = Array.from({ length: 2000 }, () => r.int(1, 19));
  const uni = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(i + 1), 0.05]));
  ok("rules: a fair d20 fits its faces (χ² test)", R.fit(fair, uni).ok, JSON.stringify(R.fit(fair, uni).chi));
  ok("rules: a d20 that never shows 20 doesn't fit", !R.fit(biased, uni).ok);
  ok("rules: a success rate near its chances passes; a far one fails", R.rate(Array(100).fill(0).map((_, i) => i < 52), Array(100).fill(0.5)).ok && !R.rate(Array(100).fill(0).map((_, i) => i < 80), Array(100).fill(0.5)).ok);
  ok("rules: the χ² limit grows with the faces", R.chiCrit(19) > 40 && R.chiCrit(19) < 46 && R.chiCrit(5) < R.chiCrit(19));

  // The demo's rulebook block passes; its planted number change is caught.
  const out = path.join(os.tmpdir(), "pb-test-rules");
  const code = await quietly(() => R.main(["--root", DEMO, "--rolls", "300", "--out", out, "--quiet"]));
  const res = JSON.parse(fs.readFileSync(path.join(out, "results.json"), "utf8"));
  ok("rules: the demo passes dice, examples, edge values and random rolls", code === 0 && res.dice.every((d) => d.ok) && res.cases.every((c) => c.ok) && res.random.every((x) => !x.bad), JSON.stringify(res.findings));
  ok("rules: a planted change to a number is caught by an edge case", res.data.length === 1 && res.data[0].status === "caught", JSON.stringify(res.data));
  ok("rules: every check counts toward rules coverage", res.cover.exercised === 2 && res.cover.idle.length === 0);
  eq("coverage: rules that cite no page are listed", require("../core/coverage").summarize([{ id: "a", rule: "x", status: "checked", cite: "Rulebook, Combat" }, { id: "b", rule: "y", status: "checked", cite: "Rulebook p. 33" }], []).noPage, ["a"]);

  // Planted bugs in a copy of the demo: a d20 that never shows 20, and a roll equal to the skill failing.
  const bug = (find, repl) => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "pb-rbug-"));
    fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: "rb", private: true }));
    fs.writeFileSync(path.join(d, "index.html"), fs.readFileSync(path.join(DEMO, "index.html"), "utf8").replace(find, repl));
    fs.cpSync(path.join(DEMO, "bots/adapters"), path.join(d, "bots/adapters"), { recursive: true });
    return d;
  };
  const b1 = bug("1 + Math.floor(Math.random() * 20)", "1 + Math.floor(Math.random() * 19)");
  const c1 = await quietly(() => R.main(["--root", b1, "--only", "dice", "--rolls", "400", "--quiet"]));
  const r1 = JSON.parse(fs.readFileSync(path.join(b1, "bots/reports/rules/results.json"), "utf8"));
  ok("rules: a d20 that never shows 20 fails the dice check", c1 === 1 && r1.findings.some((f) => f.part === "dice" && /d20-fair/.test(f.message)), JSON.stringify(r1.findings.map((f) => f.message)));
  const b2 = bug("ok = roll <= level", "ok = roll < level");
  const c2 = await quietly(() => R.main(["--root", b2, "--only", "cases", "--quiet"]));
  const r2 = JSON.parse(fs.readFileSync(path.join(b2, "bots/reports/rules/results.json"), "utf8"));
  ok("rules: a roll equal to the skill that fails is caught by the edge case", c2 === 1 && r2.findings.some((f) => /roll-equals-skill/.test(f.message)), JSON.stringify(r2.findings.map((f) => f.message)));
};
