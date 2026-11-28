/* lib/latest.js — play-bots latest: in a project that follows play-bots' main (pin ends in #main),
   install the newest main into node_modules before a test or bot run. `init --main` wires it into
   the project's pretest / prebots / prebots:quick scripts.
     - package.json and the lock file are not touched (--no-save); the lock's commit stays as the
       fallback for `npm ci`. `npm run bots:update` moves that.
     - No network → keeps the installed copy and says so. Never fails the run.
     - Skipped when the pin is not #main, or with PLAY_BOTS_LATEST=0. */
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const project = require("./project");

const PKG = require("../package.json");
const URL = (PKG.repository && PKG.repository.url ? PKG.repository.url : "https://github.com/arti47/play-bots").replace(/^git\+/, "").replace(/\.git$/, "");
const SPEC = URL.replace(/^https:\/\/github\.com\//, "github:");

function main(argv = [], { root: rootArg } = {}) {
  const say = (s) => console.log("[play-bots] " + s);
  if (process.env.PLAY_BOTS_LATEST === "0") return 0;
  const root = rootArg || project.findRoot(process.cwd());
  let pkg = {};
  try { pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")); } catch (_) { return 0; }
  const pin = ((pkg.devDependencies || {})["play-bots"] || (pkg.dependencies || {})["play-bots"] || "");
  if (!/#main$/.test(pin)) return 0; // pinned to a release: nothing to do
  let installed = "";
  try { installed = (JSON.parse(fs.readFileSync(path.join(root, "node_modules/.package-lock.json"), "utf8")).packages["node_modules/play-bots"] || {}).resolved || ""; } catch (_) {}
  let head = "";
  try { head = execSync(`git ls-remote ${URL} refs/heads/main`, { stdio: ["ignore", "pipe", "ignore"], timeout: 20000 }).toString().split(/\s/)[0]; } catch (_) {}
  if (!/^[0-9a-f]{40}$/.test(head)) { say("can't reach GitHub — using the installed copy" + (installed ? " (" + installed.slice(-7) + ")" : "")); return 0; }
  if (installed.endsWith(head)) { say("up to date (main " + head.slice(0, 7) + ")"); return 0; }
  say("taking the newest main " + head.slice(0, 7) + (installed ? " (was " + installed.slice(-7) + ")" : ""));
  try { execSync(`npm install --no-save --no-audit --no-fund ${SPEC}#${head}`, { cwd: root, stdio: ["ignore", "ignore", "inherit"] }); }
  catch (_) { say("install failed — using the installed copy"); }
  return 0;
}

module.exports = { main };
