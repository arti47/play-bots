/* bots/core/report.js — the end-of-run report: one HTML page (every mode: seats and
   styles, findings with screenshots, the story the bots wrote, the action timeline)
   plus a pass/fail summary for the terminal. Game-neutral. */
const fs = require("fs");
const path = require("path");
const coverage = require("./coverage");

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const TYPE_LABEL = { error: "JS error", stall: "Play stalls", rules: "Rules mismatch", invariant: "Broken invariant", consistency: "Views disagree", sync: "Sync / database", note: "Worth a look" };

function terminal(results, { game, seedNote }) {
  const lines = [];
  for (const r of results) {
    const byType = {};
    r.findings.forEach((f) => { byType[f.type] = (byType[f.type] || 0) + 1; });
    const kinds = Object.entries(byType).map(([k, n]) => `${n} ${k}`).join(", ") || "clean";
    lines.push(`[bots:${r.mode}] ${r.flaky ? "~ flaky" : r.pass ? "✓ pass" : "✗ FAIL"} — ${r.steps} actions, ${(r.ms / 1000).toFixed(1)}s, seed ${r.seed} — ${kinds}`);
    r.findings.filter((f) => f.type !== "note").slice(0, 8).forEach((f) => lines.push(`    ✗ ${f.type}: ${f.message}${f.count > 1 ? ` (×${f.count})` : ""}${f.bot ? ` — ${f.bot}` : ""}`));
  }
  const failed = results.filter((r) => !r.pass).length, flaky = results.filter((r) => r.flaky).length;
  lines.push(`\n${failed ? "BOTS FAILED" : "BOTS PASSED"} — ${results.length - failed}/${results.length} modes clean (${game})${flaky ? ` · ${flaky} flaky (failed once, passed on replay)` : ""}${seedNote ? " · " + seedNote : ""}`);
  return lines.join("\n");
}

// The rules matrix: every rule in the inventory, its status and how often its check ran.
function coverageCard(s) {
  if (!s) return "";
  if (!s.inventory) return `<section class="mode cov"><header><h2>Rules coverage</h2><span class="badge">Unknown</span></header><p>This adapter has no rules inventory (<code>adapter.rules</code>), so there is no record of which rules the referee checks. A clean run only says the checks that exist found nothing.</p></section>`;
  const tag = (x) => x.status === "checked" ? (x.hits ? `<span class="st ok">checked · ${x.hits}×</span>` : `<span class="st idle">checked · not exercised</span>`) : x.status === "manual" ? `<span class="st man">manual</span>` : `<span class="st gap">gap</span>`;
  const pct = s.total ? Math.round((100 * s.exercised) / s.total) : 0;
  return `<section class="mode cov"><header><h2>Rules coverage</h2><span class="badge">${pct}%</span></header>
    <p class="meta">${s.exercised} of ${s.total} rules checked in this run · ${s.idle.length} checked but not exercised · ${s.manual.length} manual · ${s.gaps.length} gaps${s.unknown.length ? ` · ${s.unknown.length} checks missing from the inventory (${esc(s.unknown.join(", "))})` : ""}</p>
    ${s.problems.length ? `<ul class="fl">${s.problems.map((p) => `<li class="f t-rules">${esc(p)}</li>`).join("")}</ul>` : ""}
    <div class="tw"><table class="seats"><thead><tr><th>Rule</th><th>Status</th><th>Source</th></tr></thead><tbody>${s.rows.map((x) => `<tr><td><b>${esc(x.id)}</b><br>${esc(x.rule)}${x.why ? `<br><small>${esc(x.why)}</small>` : ""}</td><td>${tag(x)}</td><td>${esc(x.cite)}</td></tr>`).join("")}</tbody></table></div></section>`;
}

// The same problem in several modes, listed once at the top.
function across(results) {
  const m = new Map();
  for (const r of results) for (const f of r.findings) { if (f.type === "note") continue; const k = f.type + "|" + f.message; if (!m.has(k)) m.set(k, { f, modes: [] }); m.get(k).modes.push(r.mode); }
  const many = [...m.values()].filter((x) => x.modes.length > 1);
  return many.length ? `<section class="mode"><header><h2>Seen in several modes</h2></header><ul class="fl">${many.map((x) => `<li class="f t-${esc(x.f.type)}"><b>${esc(x.f.message)}</b><div class="fd">${x.modes.map(esc).join(" · ")}</div></li>`).join("")}</ul></section>` : "";
}

function html(results, { game, title, cmd, cover }) {
  const total = results.length, ok = results.filter((r) => r.pass).length;
  const when = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const modeCard = (r) => {
    const fails = r.findings.filter((f) => f.type !== "note"), notes = r.findings.filter((f) => f.type === "note");
    const finding = (f) => `<li class="f t-${f.type}"><span class="ft">${esc(TYPE_LABEL[f.type] || f.type)}</span><b>${esc(f.message)}</b>${f.count > 1 ? ` <span class="cnt">×${f.count}</span>` : ""}<div class="fd">${f.bot ? `${esc(f.bot)} · ` : ""}${f.device ? `${esc(f.device)} · ` : ""}step ${f.step}${f.detail ? ` · ${esc(f.detail)}` : ""}</div>${f.trail && f.trail.length ? `<details open><summary>What happened, step by step</summary><div class="trail">${f.trail.map((x, i) => `<figure${i === f.trail.length - 1 ? ` class="hit"` : ""}><a href="${esc(x.shot)}"><img loading="lazy" src="${esc(x.shot)}" alt=""></a><figcaption>${esc(x.label)}</figcaption></figure>`).join("")}</div></details>` : f.shot ? `<details><summary>Screenshot</summary><img loading="lazy" src="${esc(f.shot)}" alt="Screen at the finding"></details>` : ""}</li>`;
    return `<section class="mode ${r.pass ? "pass" : "fail"}" id="m-${esc(r.mode)}">
      <header><h2>${esc(r.label)}</h2><span class="badge">${r.flaky ? "Flaky" : r.pass ? "Pass" : "Fail"}</span></header>
      ${r.flaky ? `<p class="meta flaky">Failed once, then passed when replayed with the same seed: the failure depends on timing (a race in the app, or a check that reads too early). Findings from the failed try are shown.</p>` : r.confirmed ? `<p class="meta">Replayed with the same seed: it failed again (the pictures below are from the replay).</p>` : ""}
      ${r.regression ? `<p class="meta">Saved regression <code>${esc(r.regression)}</code> (bots/regressions.json).</p>` : ""}
      <p class="meta">${r.steps} actions · ${(r.ms / 1000).toFixed(1)} s · seed <code>${r.seed}</code> · replay: <code>${esc(cmd)} --modes ${esc(r.mode)} --seed ${r.seed}</code></p>
      ${r.sync ? `<p class="meta">A phone each, synced through the stand-in Firebase: ${r.sync.writes} writes (${r.sync.denied} refused) · ${r.sync.events} deliveries · network delay ${esc(r.sync.latency.join("–"))} ms</p>` : ""}
      <table class="seats"><thead><tr><th>Seat</th><th>Style</th><th>Hero</th><th>Made by</th>${r.devices ? "<th>Device</th>" : ""}</tr></thead><tbody>${r.bots.map((b) => `<tr><td>${esc(b.name)}</td><td>${esc(b.style)}</td><td>${esc(b.hero)}</td><td>${esc(b.made)}</td>${r.devices ? `<td>${esc(b.device)}</td>` : ""}</tr>`).join("")}</tbody></table>
      ${Object.keys(r.stats || {}).length ? `<p class="stats">${Object.entries(r.stats).map(([k, v]) => `<span><b>${esc(v)}</b> ${esc(k)}</span>`).join("")}</p>` : ""}
      <h3>Findings</h3>${fails.length ? `<ul class="fl">${fails.map(finding).join("")}</ul>` : `<p class="clean">No failures.</p>`}
      ${notes.length ? `<details><summary>Worth a look (${notes.length})</summary><ul class="fl">${notes.map(finding).join("")}</ul></details>` : ""}
      <details><summary>The story the bots wrote (${r.story.length} lines)</summary><ol class="story">${r.story.map((s) => `<li class="k-${esc(s.kind)}">${esc(s.text)}${s.mech ? `<small>${esc(s.mech)}</small>` : ""}</li>`).join("")}</ol></details>
      <details><summary>Timeline (${r.timeline.length})</summary><ol class="tl">${r.timeline.map((e) => `<li${e.flag ? ` class="flag"` : ""}><span>${(e.t / 1000).toFixed(1)}s</span><b>${esc(e.bot)}</b>${e.dev ? ` <i>${esc(e.dev)}</i>` : ""} ${esc(e.text)}</li>`).join("")}</ol></details>
    </section>`;
  };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>
:root{--bg:#f6f1e6;--card:#fffdf8;--ink:#2a2118;--soft:#6b5d4d;--line:#ddd0b8;--ok:#2f6b3a;--bad:#9a2b1f;--warn:#8a5a00;--acc:#7a2418}
@media (prefers-color-scheme:dark){:root{--bg:#1b1713;--card:#25201a;--ink:#efe6d6;--soft:#b5a690;--line:#4a3f33;--ok:#7fc48b;--bad:#f08a7c;--warn:#e0b45a;--acc:#e8a08f}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif;padding:16px}main{max-width:960px;margin:0 auto}
h1{margin:0 0 4px}.sub{color:var(--soft);margin:0 0 16px}.sum{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px;padding:0;list-style:none}.sum a{display:block;padding:6px 10px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:inherit;text-decoration:none}.sum .pass b{color:var(--ok)}.sum .fail b{color:var(--bad)}
.mode{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;margin:0 0 14px}.mode header{display:flex;justify-content:space-between;align-items:center;gap:8px}.mode h2{margin:0;font-size:1.2rem}.badge{padding:2px 10px;border-radius:99px;font-weight:600}.pass .badge{background:color-mix(in srgb,var(--ok) 18%,transparent);color:var(--ok)}.fail .badge{background:color-mix(in srgb,var(--bad) 18%,transparent);color:var(--bad)}
.meta,.fd,.cnt,.stats{color:var(--soft);font-size:.9rem}code{font-size:.85rem;overflow-wrap:anywhere}.seats{border-collapse:collapse;width:100%;margin:8px 0;font-size:.92rem}.seats td,.seats th{border-bottom:1px solid var(--line);padding:4px 6px;text-align:left}
.stats{display:flex;flex-wrap:wrap;gap:12px}.fl{padding-left:0;list-style:none}.f{border-left:4px solid var(--warn);padding:6px 10px;margin:6px 0;background:color-mix(in srgb,var(--line) 25%,transparent);border-radius:0 8px 8px 0;overflow-wrap:anywhere}.f.t-error,.f.t-rules,.f.t-invariant,.f.t-sync{border-color:var(--bad)}.f.t-note{border-color:var(--soft)}.ft{display:inline-block;font-size:.78rem;text-transform:uppercase;letter-spacing:.04em;color:var(--soft);margin-right:6px}
.st{font-size:.85rem;white-space:nowrap}.st.ok{color:var(--ok)}.st.idle,.st.gap{color:var(--bad)}.st.man{color:var(--warn)}.tw{overflow-x:auto}.cov small{color:var(--soft)}
.trail{display:flex;gap:6px;overflow-x:auto;padding:6px 0}.trail figure{margin:0;flex:0 0 auto;width:140px}.trail img{width:140px;margin:0}.trail figcaption{font-size:.75rem;color:var(--soft)}.trail .hit img{border:2px solid var(--bad)}.flaky{color:var(--warn)}
.f img{max-width:100%;border:1px solid var(--line);border-radius:8px;margin-top:6px}.clean{color:var(--ok)}details{margin:8px 0}summary{cursor:pointer;color:var(--acc)}.story li,.tl li{margin:2px 0;overflow-wrap:anywhere}.story small{display:block;color:var(--soft);font-size:.82rem}.tl span{color:var(--soft);display:inline-block;min-width:3.5em}.tl .flag{color:var(--bad)}
</style></head><body><main>
<h1>${esc(title)}</h1><p class="sub">${esc(game)} · ${ok}/${total} modes clean · ${esc(when)}</p>
<ul class="sum">${results.map((r) => `<li class="${r.pass ? "pass" : "fail"}"><a href="#m-${esc(r.mode)}"><b>${r.pass ? "✓" : "✗"}</b> ${esc(r.label)}</a></li>`).join("")}</ul>
${across(results)}
${coverageCard(cover)}
${results.map(modeCard).join("")}
</main></body></html>`;
}

function write(results, outDir, meta) {
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, "index.html");
  fs.writeFileSync(file, html(results, meta));
  fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify(results, null, 2));
  if (meta.cover) fs.writeFileSync(path.join(outDir, "coverage.json"), JSON.stringify(meta.cover, null, 2));
  return file;
}

module.exports = { terminal, html, write, coverageCard, coverageLine: coverage.terminal };
