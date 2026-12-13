/* bots/core/env.js — browser + static server for bot runs. Game-neutral: an adapter
   only names the folder to serve and the page to open. */
const fs = require("fs");
const http = require("http");
const path = require("path");
const zlib = require("zlib");
const { chromium } = require("playwright-core");

const TYPES = { ".html": "text/html", ".js": "application/javascript", ".mjs": "application/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".webmanifest": "application/manifest+json" };

// Static files from `root`; requests for the stand-in Firebase (fakefire hubs) go to their hub.
// `override(path, fn)` rewrites one file as the server sends it (`fn(text) → text`; `null`
// removes it). It works where a browser route can't: Chromium's service-worker update check
// is fetched by the browser itself and never passes through page/context routes.
function serve(root) {
  const fakefire = require("./fakefire/hub");
  const overrides = new Map();
  const override = (p, fn) => { const k = "/" + String(p).replace(/^\.?\//, ""); if (fn) overrides.set(k, fn); else overrides.delete(k); };
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (fakefire.handle(req, res)) return;
      let p = decodeURIComponent(req.url.split("?")[0]);
      if (p === "/") p = "/index.html";
      fs.readFile(path.join(root, p), (err, data) => {
        if (err) { res.writeHead(404); res.end("not found"); return; }
        const fn = overrides.get(p);
        if (fn) data = Buffer.from(String(fn(data.toString("utf8"))));
        const type = TYPES[path.extname(p)] || "text/plain";
        // Text is sent compressed when the browser asks, as every real host does (GitHub Pages, Firebase Hosting…),
        // so a speed check measures what a player downloads.
        if (/text|javascript|json|svg|manifest/.test(type) && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
          res.writeHead(200, { "Content-Type": type, "Content-Encoding": "gzip", Vary: "Accept-Encoding" });
          res.end(zlib.gzipSync(data)); return;
        }
        res.writeHead(200, { "Content-Type": type });
        res.end(data);
      });
    });
    server.listen(0, () => resolve({ server, url: "http://127.0.0.1:" + server.address().port, override }));
  });
}

// A usable Chromium: env override → Playwright's own → any chromium-* under PLAYWRIGHT_BROWSERS_PATH.
function chromiumPath() {
  if (process.env.CHROMIUM_BIN && fs.existsSync(process.env.CHROMIUM_BIN)) return process.env.CHROMIUM_BIN;
  try { const p = chromium.executablePath(); if (p && fs.existsSync(p)) return p; } catch (_) {}
  const base = process.env.PLAYWRIGHT_BROWSERS_PATH || "/opt/pw-browsers";
  let dirs = []; try { dirs = fs.readdirSync(base); } catch (_) { return undefined; }
  for (const d of dirs.filter((x) => /^chromium/.test(x))) {
    for (const sub of ["chrome-linux/chrome", "chrome-linux64/chrome", "chrome"]) { const p = path.join(base, d, sub); if (fs.existsSync(p)) return p; }
  }
  return undefined;
}

async function launch() {
  return chromium.launch({ executablePath: chromiumPath(), headless: true, args: ["--no-sandbox"] });
}

// Seeded Math.random (mulberry32) installed before any app script runs, so a run replays exactly.
function seedScript(seed) {
  return `(() => { let a = ${seed >>> 0}; Math.random = function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();`;
}

module.exports = { serve, launch, seedScript, chromiumPath };
