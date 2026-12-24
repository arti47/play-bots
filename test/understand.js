/* test/understand.js — the understanding checks' self-test (play-bots understand): a confusing screen is caught, the same screen made
   clear isn't, --was finds what confused a person on an older version, packs give nothing away, marks and the list, the beginner's phone. */
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const APP = (good) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fx</title><style>body{font:16px sans-serif;margin:0;padding:12px}button{min-height:44px}small{display:block}</style></head>
<body><nav><button>Story</button> <button>Hero</button></nav><main id="m"></main><script>
const GOOD = ${good};
const S = { threat: GOOD
  ? '<div class="card"><h2>Is this danger over?</h2><button>Yes, it is over<small>What you did was about this, and it worked</small></button><button>No, it happens now<small>You choose what goes wrong</small></button><button>Not yet<small>I will ask again next turn</small></button></div>'
  : '<div class="card"><h2>Did that deal with the Threat?</h2><p>A success aimed at it stops it; so does an extra feat.</p><button>Yes</button><button>No</button><button>Not yet</button></div>',
  write: GOOD
  ? '<div class="card"><label><span>What happens next</span><textarea id="w" placeholder="Tap one below, or write"></textarea></label><p>Tap the one you like best.</p><button class="idea"><b>The guard falls asleep.</b><small>Your clue: the empty cup</small></button></div>'
  : '<div class="card"><label><span>Consequence</span><textarea id="w" placeholder="Write it"></textarea></label><button class="idea"><b>They saw it last night.</b></button></div>',
  notes: '<div class="card"><label><span>What is at risk?</span><textarea id="v"></textarea></label>' + (GOOD ? '<button>Help me choose one of three</button>' : '') + '</div>',
  roll: '<div class="card" id="res"><h2>' + (GOOD ? "It works, but at a cost" : "7–9 Success and Consequences") + '</h2><p>' + (GOOD ? "Your total is 9." : "Go to the Dungeon tab.") + '</p><button onclick="localStorage.setItem(\\'n\\', 1 + +(localStorage.getItem(\\'n\\') || 0)); show(\\'roll\\')">Roll</button> <span id="n"></span></div>' };
function show(k) { document.getElementById("m").innerHTML = S[k]; const n = document.getElementById("n"); if (n) n.textContent = "Rolled " + (localStorage.getItem("n") || 0) + " times"; }
show("roll");</script></body></html>`;
const ADAPTER = `const open = (k) => async (u) => { await u.eval((x) => show(x), k); };
module.exports = { name: "Fixture", entry: "/index.html", modes: ["solo"], quickModes: ["solo"], ux: { nav: "nav", result: "#res", jargon: [{ word: "Threat", plain: "a danger" }] },
  understand: { sel: { idea: ".idea" }, talk: [/aimed at it/], extra: "() => (GOOD || !document.getElementById('res') ? [] : [{ what: 'nothing after the roll' }])", hint: "It is a story game.", screens: [
    { name: "Threat card", open: open("threat"), truth: "It worked, so Yes.", was: "HEAD~1", said: "What to do here?" },
    { name: "Write", open: open("write"), ask: "Who saw it?" },
    { name: "Notes", open: open("notes") },
    { name: "Result", open: open("roll"), storage: false } ] } };`;
module.exports = async function understand({ ok, quietly, DEMO }) {
  const U = require("../lib/understand"), d = fs.mkdtempSync(path.join(os.tmpdir(), "pb-und-")), w = (f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
  const git = (...a) => cp.execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: d, stdio: "ignore" });
  w("package.json", JSON.stringify({ name: "fx", private: true })); w("bots/adapters/fx/index.js", ADAPTER); w("index.html", APP(false)); git("init", "-q"); git("add", "."); git("commit", "-qm", "old");
  const run = (...a) => quietly(() => U.main([...a, "--root", d, "--quiet"])), scan = (k = "now") => JSON.parse(fs.readFileSync(path.join(d, "bots/reports/understand", k, "scan.json"), "utf8")), has = (R, s, id) => R.find((r) => r.name === s).found.some((f) => f.id === id);
  let code = await run(), R = scan();
  ok("understand: a card whose buttons don't say when to pick them", code === 0 && has(R, "Threat card", "bare-choice") && has(R, "Threat card", "rulebook-talk") && has(R, "Threat card", "game-word"), JSON.stringify(R[0]));
  ok("understand: an empty box with nothing to tap (a box with ideas is fine), and an idea about “they”", has(R, "Notes", "blank-box") && !has(R, "Write", "blank-box") && has(R, "Write", "who-is-it"), JSON.stringify(R.map((r) => r.found)));
  ok("understand: a result that reads like an amount, and help naming a tab that isn't there", has(R, "Result", "range-headline") && has(R, "Result", "no-next") && has(R, "Result", "gone-name"), JSON.stringify(R[3].found));
  ok("understand: --strict fails on an unclear screen", (await run("--strict")) === 1);
  w("index.html", APP(true)); git("add", "."); git("commit", "-qm", "clear"); code = await run("--strict"); R = scan();
  ok("understand: the same screens made clear pass", code === 0 && R.every((r) => !r.found.some((f) => f.level === "unclear")), JSON.stringify(R.map((r) => r.found)));
  await run("--was"); const W = scan("was");
  ok("understand: --was finds it again on the version that confused a person", W.length === 1 && has(W, "Threat card", "bare-choice") && W[0].said === "What to do here?");
  const pk = path.join(d, "blind"); await run("pack", "--out", pk); const files = fs.readdirSync(pk), all = files.filter((f) => /txt|md/.test(f)).map((f) => fs.readFileSync(path.join(pk, f), "utf8")).join("\n");
  ok("understand: a pack has pictures, words and the extra question, and gives no answer away", files.length === 9 && /Is this danger over/.test(all) && /EXTRA QUESTION/.test(all) && !/It worked, so Yes|What to do here|Threat card/.test(all), files.join());
  const A = (sure, o) => [1, 2, 3, 4].map((n) => ({ n: "0" + n, next: "do it", button: "x", sure, proof: ["Is this danger over", "Tap the one you like best", "Help me choose one of three", "It works"][n - 1], unclear: [], ...(o || {}) }));
  w("blind/careful.json", JSON.stringify(A(90))); w("blind/hurried.json", JSON.stringify([A(50)[0], { ...A(95)[1], proof: "words that are not there" }, A(95)[2], A(95)[3]])); w("blind/judged.json", JSON.stringify({ result: { careful: "stuck", fix: "Say what the total means." } }));
  await run("mark", pk); const M = JSON.parse(fs.readFileSync(path.join(d, "bots/reports/understand/marks", fs.readdirSync(path.join(d, "bots/reports/understand/marks"))[0]), "utf8")), mk = (id, who) => M.find((m) => m.id === id && m.who === who).mark;
  ok("understand: sure and right is clear; unsure, or proof that isn't on the screen, is a guess; a judged mark wins", mk("threat-card", "careful") === "clear" && mk("threat-card", "hurried") === "guessed" && mk("write", "hurried") === "guessed" && mk("result", "careful") === "stuck", JSON.stringify(M.map((m) => [m.id, m.who, m.mark])));
  const html = fs.readFileSync(path.join(d, "bots/reports/understand/index.html"), "utf8"); ok("understand: one list, worst first, with the fix", html.indexOf("Result — Stuck") > 0 && html.indexOf("Result — Stuck") < html.indexOf("Threat card — Guessed") && /Say what the total means/.test(html));
  // the beginner's phone
  let out = ""; const say = async (...a) => { const l = console.log; out = ""; console.log = (x) => { out += x + "\n"; }; try { await U.main(["play", "t" + process.pid, ...a, "--root", d]); } finally { console.log = l; } return out; };
  await say("open"); const n = (out.match(/^(\d+)  Roll$/m) || [])[1];
  ok("understand play: a first launch with the words and the controls", /It works, but at a cost/.test(out) && !!n && /answer first/.test(out), out.slice(0, 400));
  ok("understand play: no tap before the questions are answered", /answer first/.test(await say("tap", n)));
  const full = { next: "roll", button: "Roll", will_happen: "dice", type: "", avoid: "", sure: 80, proof: "It works, but at a cost", ignore: "", where_am_i: "", way_back: "", finished: "" };
  await say("answer", JSON.stringify(full)); const good = /^ok\n/.test(out); await say("tap", n); const tapped = /Rolled 1 times/.test(out); const wait = /first say what happened/.test(await say("tap", n)); await say("after", '{"as_expected":true,"what":"x"}');
  ok("understand play: answer, tap, then say what happened", good && tapped && wait, out);
  await say("answer", JSON.stringify({ ...full, proof: "nothing like this" })); ok("understand play: proof that isn't on the screen counts as a guess", /counts as a guess/.test(out)); await say("nextday"); ok("understand play: nextday reopens the app with what was saved", /Rolled 1 times/.test(out), out.slice(0, 300)); await say("end", "{}");
  const log = JSON.parse(fs.readFileSync(path.join(d, "bots/reports/understand/play/t" + process.pid + "/log.json"), "utf8")); ok("understand play: the whole session is saved", log.log.some((x) => x.t === "nextday") && log.log.slice(-1)[0].t === "end");
  // a game with only a ui block, or nothing at all, works too
  ok("understand: the demo game runs without an understand block", (await quietly(() => U.main(["--root", DEMO, "--quiet", "--app", "now"]))) === 0);
};
