/* lib/init.js — set play-bots up in a project (npx github:arti47/play-bots init).
     - package.json: play-bots (pinned to this version's tag) + playwright-core as dev dependencies,
       scripts "bots" and "bots:quick"
     - bots/adapters/<game>/: a starter adapter (only if that folder does not exist yet)
     - .gitignore: bots/reports/, bots/.drive/
     - .claude/agents/solo-rpg-playtester.md: the AI playtester
     - .claude/agents/comprehension-beginner.md, comprehension-marker.md: the AI beginners (play-bots understand)
     - .claude/agents/ux-stranger.md: the AI stranger (UX bots: plays as a persona from the screen only)
     - scripts "bots:ux" / "bots:ux:all" (the UX bots), .gitignore bots/.ux-drive/
     - .claude/skills/play-bots/SKILL.md: tells Claude in this project how to run, port and extend the bots
     - the game tester: .claude/skills/game-tester/SKILL.md ("quick test" / "full test"), .claude/agents/game-tester-checker.md,
       .claude/game-tester/{LESSONS,STATE,RUNLOG,CASES}.md (only if missing), docs/LESSONS-FOR-OTHER-APPS.md,
       docs/game-app-testing-guide.md, docs/play-together-prompt.md (only if missing)
     - npm install (unless --no-install)
   Safe to run again: it never overwrites your adapter; --update refreshes the agent, the skill and the pin.
   --main follows play-bots' main branch instead of a release tag (adds script "bots:update" to take the
   latest main into the lock) and runs `play-bots latest` before test / bots / bots:quick, so every
   run uses the newest main; a project already on main stays on main with --update. */
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const project = require("./project");

const PKG = require("../package.json");
const TPL = path.join(__dirname, "..", "templates");
const REPO = (PKG.repository && PKG.repository.url ? PKG.repository.url : "github:arti47/play-bots").replace(/^git\+https:\/\/github\.com\/|^https:\/\/github\.com\//, "github:").replace(/\.git$/, "");

function flag(argv, name) { const i = argv.indexOf(name); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true) : null; }
const slug = (s) => String(s || "game").toLowerCase().replace(/^@[^/]+\//, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "game";

function copyTemplate(src, dest, vars) {
  let text = fs.readFileSync(src, "utf8");
  for (const [k, v] of Object.entries(vars)) text = text.split(`{{${k}}}`).join(v);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, text);
}

async function main(argv = [], { root: rootArg } = {}) {
  const say = (s) => console.log(s);
  const root = path.resolve(flag(argv, "--root") || rootArg || process.cwd());
  const update = !!flag(argv, "--update");
  let main = !!flag(argv, "--main");
  const pkgFile = path.join(root, "package.json");
  let pkg;
  if (fs.existsSync(pkgFile)) pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
  else { pkg = { name: slug(path.basename(root)), private: true, scripts: {} }; say("• No package.json here: created one."); }
  const game = slug(flag(argv, "--game") || (project.listGames(root)[0]) || pkg.name);
  const done = [];

  // package.json
  pkg.devDependencies = pkg.devDependencies || {};
  const had = pkg.devDependencies["play-bots"] || "";
  if (/#main$/.test(had)) main = true; // a project that follows main keeps following it
  const pin = main ? `${REPO}#main` : `${REPO}#v${PKG.version}`;
  if (!had || update || main) { if (had !== pin) { pkg.devDependencies["play-bots"] = pin; done.push(`play-bots → ${pin}`); } }
  if (!pkg.devDependencies["playwright-core"] && !(pkg.dependencies || {})["playwright-core"] && !pkg.devDependencies.playwright) { pkg.devDependencies["playwright-core"] = PKG.dependencies["playwright-core"]; done.push("playwright-core added"); }
  pkg.scripts = pkg.scripts || {};
  // A project that carried its own copy of the runner (bots/run.js) moves to the package's.
  if (!pkg.scripts.bots || /bots\/run\.js/.test(pkg.scripts.bots)) { pkg.scripts.bots = "play-bots run"; done.push('script "bots"'); }
  if (!pkg.scripts["bots:quick"]) { pkg.scripts["bots:quick"] = "play-bots run --quick"; done.push('script "bots:quick"'); }
  // The UX bots (since 1.3.0): personas play the adapter's ux.tasks and report where people get stuck.
  if (!pkg.scripts["bots:ux"]) { pkg.scripts["bots:ux"] = "play-bots ux"; done.push('script "bots:ux"'); }
  if (!pkg.scripts["bots:ux:all"]) { pkg.scripts["bots:ux:all"] = "play-bots ux --personas all"; done.push('script "bots:ux:all"'); }
  // Functionality checks (since 1.4.0): free exploration, and health (old saves, a new version mid-game, many sessions, speed).
  if (!pkg.scripts["bots:explore"]) { pkg.scripts["bots:explore"] = "play-bots explore"; done.push('script "bots:explore"'); }
  if (!pkg.scripts["bots:health"]) { pkg.scripts["bots:health"] = "play-bots health"; done.push('script "bots:health"'); }
  // Rules checks (since 1.5.0): dice fairness, rulebook examples, edge values, random states, planted number changes.
  if (!pkg.scripts["bots:rules"]) { pkg.scripts["bots:rules"] = "play-bots rules"; done.push('script "bots:rules"'); }
  if (!pkg.scripts["bots:ui"]) { pkg.scripts["bots:ui"] = "play-bots ui"; done.push('script "bots:ui"'); }
  // Human understanding (since 1.8.0): does a beginner know what to do on every screen?
  if (!pkg.scripts["bots:understand"]) { pkg.scripts["bots:understand"] = "play-bots understand"; done.push('script "bots:understand"'); }
  if (!pkg.scripts["bots:trends"]) { pkg.scripts["bots:trends"] = "play-bots trends"; done.push('script "bots:trends"'); }
  // The lock file records one commit of main; this takes the newest one.
  const upd = `npm install --save-dev --no-audit --no-fund ${REPO}#main`;
  if (main && pkg.scripts["bots:update"] !== upd) { pkg.scripts["bots:update"] = upd; done.push('script "bots:update"'); }
  // On main: take the newest main before every test and bot run (play-bots latest). An existing
  // pre-script keeps its own command after it.
  // If the installed copy is too old to know `latest` (a pull without npm install), install the
  // newest main instead; if that fails too (offline), carry on with what is installed.
  if (main) {
    const LATEST = `(play-bots latest || npm install --no-save --no-audit --no-fund ${REPO}#main || echo "[play-bots] using the installed copy")`;
    for (const s of ["pretest", "prebots", "prebots:quick", "prebots:ux", "prebots:explore", "prebots:health", "prebots:rules", "prebots:ui", "prebots:understand"]) {
      let cur = pkg.scripts[s] || "";
      if (cur.includes(LATEST)) continue;
      cur = cur.replace(/^\(play-bots latest[^)]*\)( && )?|^play-bots latest( && )?/, ""); // an older form of this step
      pkg.scripts[s] = cur ? LATEST + " && " + cur : LATEST;
      done.push(`script "${s}" → play-bots latest`);
    }
  }
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + "\n");

  // adapter
  const adir = path.join(project.adaptersDir(root), game);
  if (!fs.existsSync(path.join(adir, "index.js"))) {
    for (const f of ["index.js", "flows.js", "referee.js"]) copyTemplate(path.join(TPL, "adapter", f), path.join(adir, f), { GAME: game, NAME: pkg.name || game });
    done.push(`starter adapter in bots/adapters/${game}/`);
  }

  // .gitignore
  const gi = path.join(root, ".gitignore");
  const lines = fs.existsSync(gi) ? fs.readFileSync(gi, "utf8") : "";
  const want = ["bots/reports/", "bots/.drive/", "bots/.ux-drive/"].filter((l) => !lines.split(/\r?\n/).includes(l));
  if (want.length) { fs.writeFileSync(gi, lines + (lines && !lines.endsWith("\n") ? "\n" : "") + "# play-bots\n" + want.join("\n") + "\n"); done.push(".gitignore"); }

  // Claude: the playtester agent and the project skill
  const agent = path.join(root, ".claude", "agents", "solo-rpg-playtester.md");
  if (!fs.existsSync(agent) || update) { copyTemplate(path.join(TPL, "agent", "solo-rpg-playtester.md"), agent, {}); done.push(".claude/agents/solo-rpg-playtester.md"); }
  const stranger = path.join(root, ".claude", "agents", "ux-stranger.md");
  if (!fs.existsSync(stranger) || update) { copyTemplate(path.join(TPL, "agent", "ux-stranger.md"), stranger, {}); done.push(".claude/agents/ux-stranger.md"); }
  for (const a of ["comprehension-beginner", "comprehension-marker"]) { const f = path.join(root, ".claude", "agents", a + ".md"); if (!fs.existsSync(f) || update) { copyTemplate(path.join(TPL, "agent", a + ".md"), f, {}); done.push(`.claude/agents/${a}.md`); } }
  // The game tester (since 1.9.0): a skill ("quick test" / "full test"), its read-only checker, and its own
  // memory files (written once, never overwritten — they are the project's), plus the shared docs it reads.
  const tester = path.join(root, ".claude", "skills", "game-tester", "SKILL.md");
  if (!fs.existsSync(tester) || update) { copyTemplate(path.join(TPL, "tester", "SKILL.md"), tester, { GAME: game, VERSION: PKG.version }); done.push(".claude/skills/game-tester/SKILL.md"); }
  const checker = path.join(root, ".claude", "agents", "game-tester-checker.md");
  if (!fs.existsSync(checker) || update) { copyTemplate(path.join(TPL, "agent", "game-tester-checker.md"), checker, {}); done.push(".claude/agents/game-tester-checker.md"); }
  for (const f of ["LESSONS.md", "STATE.md", "RUNLOG.md", "CASES.md"]) { const d = path.join(root, ".claude", "game-tester", f); if (!fs.existsSync(d)) { copyTemplate(path.join(TPL, "tester", f), d, {}); done.push(`.claude/game-tester/${f}`); } }
  for (const f of ["LESSONS-FOR-OTHER-APPS.md", "game-app-testing-guide.md", "play-together-prompt.md"]) { const d = path.join(root, "docs", f); if (!fs.existsSync(d)) { copyTemplate(path.join(TPL, "docs", f), d, {}); done.push(`docs/${f}`); } }
  const skill = path.join(root, ".claude", "skills", "play-bots", "SKILL.md");
  if (!fs.existsSync(skill) || update) { copyTemplate(path.join(TPL, "skill", "SKILL.md"), skill, { GAME: game, VERSION: PKG.version }); done.push(".claude/skills/play-bots/SKILL.md"); }

  say(`play-bots ${PKG.version} set up in ${root}`);
  done.forEach((d) => say("  ✓ " + d));
  // .claude/ is often gitignored: say so, since the agent and skill are worth sharing with the project.
  try {
    const ignored = execSync("git check-ignore .claude/agents/solo-rpg-playtester.md .claude/skills/play-bots/SKILL.md", { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    if (ignored) say(`  ! ${ignored.split("\n").join(", ")} ${ignored.includes("\n") ? "are" : "is"} gitignored here — commit with "git add -f" to share ${ignored.includes("\n") ? "them" : "it"}.`);
  } catch (_) { /* not a git repo, or nothing ignored */ }
  if (!flag(argv, "--no-install")) {
    say("Installing (npm install)…");
    try { execSync(main && update ? upd : "npm install --no-audit --no-fund", { cwd: root, stdio: "inherit" }); }
    catch (e) { say("npm install failed — run it yourself, then: npm run bots:quick"); return 1; }
  }
  say(`\nNext:\n  1. Tag the controls in your app with data-bot="…" (see node_modules/play-bots/README.md, "Porting").\n  2. Fill in bots/adapters/${game}/ (modes, setup, the session script, the referee).\n  3. npm run bots:quick   — then npm run bots for full campaigns.\n  4. Add a ux block to the adapter (tasks with budgets, jargon) and run npm run bots:ux — the UX bots.\nIn Claude Code: "port the play bots to this game" uses .claude/skills/play-bots; "quick test" runs the game tester.`);
  return 0;
}

module.exports = { main };
