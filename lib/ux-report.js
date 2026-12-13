/* lib/ux-report.js — the UX report: one HTML page + results.json, and a line in the history file.
   Sections: the ease score (overall, per persona, per screen) with its trend; budgets per task ×
   persona; every stuck point grouped by screen with its picture, ranked by how many personas hit it;
   tap heatmaps; interruptions, undo, app update; the AI stranger's sessions (thoughts, surprises,
   quiz, teach-back, critique); A/B comparison. Game-neutral. */
const fs = require("fs");
const path = require("path");
const { ease, WEIGHT } = require("../core/ux/checks");

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 100);

function summarise(R) {
  const all = R.runs.flatMap((r) => r.findings).concat(R.extra || []).concat((R.ai || []).flatMap((s) => s.findings || []));
  const fails = all.filter((f) => f.sev === "fail").length, warns = all.filter((f) => f.sev === "warn").length;
  const budgetBroken = all.filter((f) => f.kind === "budget").length;
  const byPersona = {}; for (const r of R.runs) (byPersona[r.persona] = byPersona[r.persona] || []).push(r.metrics.ease);
  const byScreen = {}; for (const r of R.runs) for (const s of r.steps) (byScreen[s.screen] = byScreen[s.screen] || []).push(s.ease);
  let winner = "";
  if ((R.variants || []).length > 1) { const sc = {}; for (const v of R.variants) { const rs = R.runs.filter((r) => r.variant === v); sc[v] = avg(rs.map((r) => r.metrics.ease)) - rs.reduce((a, r) => a + r.metrics.taps, 0) / Math.max(1, rs.length) - rs.flatMap((r) => r.findings).filter((f) => f.sev === "fail").length * 5; } winner = Object.entries(sc).sort((a, b) => b[1] - a[1]).map(([v, s]) => `${v} (${Math.round(s)})`).join(" > "); }
  return { all, fails, warns, budgetBroken, ease: avg(R.runs.map((r) => r.metrics.ease)), byPersona: Object.fromEntries(Object.entries(byPersona).map(([k, v]) => [k, avg(v)])), byScreen: Object.fromEntries(Object.entries(byScreen).map(([k, v]) => [k, avg(v)])), winner };
}

function write(outDir, R, historyFile) {
  const S = summarise(R);
  let hist = []; try { hist = JSON.parse(fs.readFileSync(historyFile, "utf8")); } catch (_) {}
  // Flat numbers too (bots/history/ux.json is read by play-bots trends): ease per persona, a newcomer's taps per task.
  const flat = {}; for (const [p, e] of Object.entries(S.byPersona)) flat["ease:" + p] = e;
  for (const r of R.runs) if (r.persona === "newbie" && r.metrics.done && !r.variant) flat["taps:" + r.task] = r.metrics.taps;
  hist.push({ at: R.at, ease: S.ease, fails: S.fails, warns: S.warns, ...flat, byPersona: S.byPersona, kinds: S.all.reduce((m, f) => ((m[f.kind] = (m[f.kind] || 0) + 1), m), {}) });
  hist = hist.slice(-60);
  fs.mkdirSync(path.dirname(historyFile), { recursive: true }); fs.writeFileSync(historyFile, JSON.stringify(hist, null, 1));
  fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify(R, null, 1));
  const prev = hist.length > 1 ? hist[hist.length - 2] : null;
  const delta = (now, was) => (was == null ? "" : now === was ? " <small>(same)</small>" : ` <small class="${now > was ? "up" : "down"}">(${now > was ? "+" : ""}${now - was})</small>`);
  const spark = (vals) => { if (vals.length < 2) return ""; const w = 160, h = 34, mx = 100; const pts = vals.map((v, i) => `${Math.round((i / (vals.length - 1)) * w)},${Math.round(h - (v / mx) * h)}`).join(" "); return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2"/></svg>`; };
  // Stuck points grouped by screen + kind, ranked by personas affected and weight.
  const groups = new Map();
  for (const f of S.all) { const k = f.screen + "|" + f.kind; if (!groups.has(k)) groups.set(k, { ...f, personas: new Set(), details: new Set(), shots: [] }); const g = groups.get(k); if (f.persona) g.personas.add(f.persona); if (f.detail) g.details.add(f.detail); if (f.shot && g.shots.length < 3 && !g.shots.includes(f.shot)) g.shots.push(f.shot); }
  const ranked = [...groups.values()].sort((a, b) => (WEIGHT[b.sev] || 0) * (b.personas.size || 1) - (WEIGHT[a.sev] || 0) * (a.personas.size || 1));
  const card = (g) => `<article class="f ${g.sev}"><header><span class="sev">${g.sev}</span> <b>${esc(g.message)}</b> <span class="where">${esc(g.screen)}</span> <span class="who">${[...g.personas].map(esc).join(", ")}</span></header><ul>${[...g.details].slice(0, 4).map((d) => `<li>${esc(d)}</li>`).join("")}</ul>${g.fix ? `<p class="fix">Suggested: ${esc(g.fix)}</p>` : ""}<div class="shots">${g.shots.map((s) => `<a href="${esc(s)}"><img loading="lazy" src="${esc(s)}"></a>`).join("")}</div></article>`;
  // Heatmaps: one picture per screen with every tap (blue) and every stuck point (red).
  const heat = new Map();
  for (const r of R.runs) for (let i = 0; i < r.steps.length; i++) { const s = r.steps[i]; if (!heat.has(s.screen)) heat.set(s.screen, { shot: s.shot, taps: [], stuck: 0, w: 390 }); const h = heat.get(s.screen); const next = r.steps[i + 1]; if (next && next.taps) h.taps.push(...next.taps); if (s.findings && s.findings.length) h.stuck++; }
  const heatHtml = [...heat.entries()].slice(0, 40).map(([sc, h]) => `<figure class="heat"><div class="hw"><img loading="lazy" src="${esc(h.shot)}">${h.taps.slice(0, 120).map((t) => `<i style="left:${t.x}px;top:${t.y}px" title="${esc(t.on || "")}"></i>`).join("")}</div><figcaption>${esc(sc)} · ease ${S.byScreen[sc] ?? "–"} · ${h.taps.length} taps</figcaption></figure>`).join("");
  const personaRows = Object.entries(S.byPersona).map(([p, e]) => `<tr><td>${esc((R.personas.find((x) => x.id === p) || {}).label || p)}</td><td><b>${e}</b>${delta(e, prev && prev.byPersona ? prev.byPersona[p] : null)}</td><td>${spark(hist.map((h) => (h.byPersona || {})[p]).filter((v) => v != null))}</td></tr>`).join("");
  const screenRows = Object.entries(S.byScreen).sort((a, b) => a[1] - b[1]).map(([s, e]) => `<tr><td>${esc(s)}</td><td class="${e < 60 ? "bad" : e < 85 ? "meh" : "ok"}">${e}</td></tr>`).join("");
  const budgetRows = R.runs.map((r) => `<tr class="${r.findings.some((f) => f.kind === "budget") ? "bad" : ""}"><td>${esc(r.persona)}</td><td>${esc(r.task)}${r.variant ? " [" + esc(r.variant) + "]" : ""}</td><td>${r.metrics.done ? "✓" : "✗ stuck"}</td><td>${r.metrics.taps}${r.metrics.tapBudget ? " / " + r.metrics.tapBudget : ""}</td><td>${r.metrics.seconds}s${r.metrics.secBudget ? " / " + r.metrics.secBudget + "s" : ""}</td><td>${r.metrics.ease}</td><td><code>${esc(r.id)}</code>${r.video ? ` · <a href="${esc(r.video)}">video</a>` : ""}</td></tr>`).join("");
  const inter = (R.interrupts || []).map((x) => `<tr class="${x.lost || x.lostWork || (!x.done && !x.notReached) ? "bad" : ""}"><td>${esc(x.task)}</td><td>${esc(x.kind)}${x.at != null ? ` <small>at tap ${x.at}</small>` : ""}</td><td>${x.notReached ? "<small>task ended before</small>" : `${esc(x.before)} → ${esc(x.after)}`}</td><td>${x.primary ? esc(x.primary) : x.notReached ? "" : "<em>no clear next step</em>"}</td><td>${x.notReached ? "" : x.lostWork ? "✗ data lost" : "✓"}</td><td>${x.notReached ? "" : x.done ? "✓ finished" : "✗ couldn't carry on"}</td><td>${x.shot ? `<a href="${esc(x.shot)}">picture</a>` : ""}</td></tr>`).join("");
  const learn = R.runs.filter((r) => (r.attempts || []).length > 1).map((r) => `<tr class="${r.findings.some((f) => f.kind === "not-easier" || f.kind === "still-needs-help") ? "bad" : ""}"><td>${esc(r.task)}</td><td>${r.attempts.map((a) => a.taps).join(" → ")}</td><td>${r.attempts.map((a) => a.seconds + "s").join(" → ")}</td><td>${r.attempts.map((a) => a.help).join(" → ")}</td><td>${r.attempts.every((a) => a.done) ? "✓" : "✗ stopped at attempt " + r.attempts[r.attempts.length - 1].a}</td></tr>`).join("");
  const veteran = (() => { const nb = {}, vt = {}; for (const r of R.runs) { if (r.persona === "newbie" && r.metrics.done) nb[r.task] = r.metrics.taps; if (r.persona === "rules-veteran" && r.metrics.done) vt[r.task] = r.metrics.taps; } return Object.keys(nb).filter((t) => vt[t] != null).map((t) => `<tr><td>${esc(t)}</td><td>${nb[t]}</td><td>${vt[t]}</td></tr>`).join(""); })();
  const undo = (R.undo || []).map((x) => `<tr class="${x.ok ? "" : "bad"}"><td>${esc(x.what)}</td><td>${x.ok ? "✓ can undo" : "✗ no undo offered"}</td><td><a href="${esc(x.shot)}">picture</a></td></tr>`).join("");
  const ai = (R.ai || []).map((s) => `<article class="ai"><h3>${esc(s.persona)} — “${esc(s.goal)}” <small>${esc(s.at || "")}</small></h3><p>${s.done ? "✓ reached the goal" : "✗ did not reach the goal"} · ${s.taps || 0} taps · ${s.surprises || 0} surprises · ${s.stuck || 0} stuck · hesitation avg ${s.hesitation || "–"} s · quiz ${s.quiz ? s.quiz.right + "/" + s.quiz.total : "–"}</p>${(s.thoughts || []).length ? `<details><summary>Thinking aloud (${s.thoughts.length})</summary><ol>${s.thoughts.map((t) => `<li><b>${esc(t.screen || "")}</b> ${esc(t.text)}</li>`).join("")}</ol></details>` : ""}${s.teachBack ? `<p><b>Teach-back:</b> ${esc(s.teachBack)}</p>` : ""}${(s.critique || []).length ? `<details><summary>Design critique (${s.critique.length})</summary><ul>${s.critique.map((c) => `<li><b>${esc(c.screen)}</b>: ${esc(c.text)}</li>`).join("")}</ul></details>` : ""}</article>`).join("");
  const ab = (R.variants || []).length > 1 ? `<section><h2>A/B</h2><p>Winner: <b>${esc(S.winner)}</b> (ease − average taps − 5 per fail)</p><table><tr><th>variant</th><th>ease</th><th>avg taps</th><th>fails</th></tr>${R.variants.map((v) => { const rs = R.runs.filter((r) => r.variant === v); return `<tr><td>${esc(v)}</td><td>${avg(rs.map((r) => r.metrics.ease))}</td><td>${(rs.reduce((a, r) => a + r.metrics.taps, 0) / Math.max(1, rs.length)).toFixed(1)}</td><td>${rs.flatMap((r) => r.findings).filter((f) => f.sev === "fail").length}</td></tr>`; }).join("")}</table></section>` : "";
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>UX report — ${esc(R.game)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;padding:16px;max-width:1100px;margin:auto;color:#1d1d1f;background:#fafaf8}h1{margin:.2em 0}h2{margin-top:1.6em;border-bottom:1px solid #ddd}table{border-collapse:collapse;width:100%;font-size:14px}td,th{padding:4px 8px;border-bottom:1px solid #eee;text-align:left;vertical-align:top}tr.bad td,td.bad{background:#fde8e6}td.meh{background:#fff6dd}td.ok{background:#e9f7ec}.big{font-size:48px;font-weight:700}.up{color:#1a7f37}.down{color:#c0392b}
.f{border:1px solid #ddd;border-left:6px solid #999;border-radius:6px;padding:8px 12px;margin:10px 0;background:#fff}.f.fail{border-left-color:#c0392b}.f.warn{border-left-color:#e6a100}.f.note{border-left-color:#888}.sev{text-transform:uppercase;font-size:11px;font-weight:700}.where{color:#555}.who{float:right;color:#777;font-size:13px}.shots img{height:220px;margin:4px;border:1px solid #ccc;border-radius:6px}.fix{color:#1a5fb4}
.heats{display:flex;flex-wrap:wrap;gap:12px}.heat{margin:0;width:200px}.hw{position:relative;width:390px;transform:scale(.5128);transform-origin:0 0;height:844px;margin-bottom:-411px}.hw img{width:390px}.hw i{position:absolute;width:18px;height:18px;margin:-9px;border-radius:50%;background:rgba(30,100,255,.35)}figcaption{font-size:12px}.ai{background:#fff;border:1px solid #ddd;border-radius:6px;padding:8px 12px;margin:8px 0}small{color:#777}</style>
<h1>How easy is ${esc(R.game)} to use?</h1><p>${esc(R.at)} · ${esc(R.browser)} · ${R.personas.length} personas × ${R.tasks.length} tasks${R.variants.length ? " · variants " + R.variants.join(", ") : ""}</p>
<p><span class="big">${S.ease}</span>/100 ease${delta(S.ease, prev ? prev.ease : null)} ${spark(hist.map((h) => h.ease))} · <b>${S.fails}</b> fail · <b>${S.warns}</b> warn · <b>${S.budgetBroken}</b> budget(s) broken</p>
<section><h2>Personas</h2><table><tr><th>persona</th><th>ease</th><th>trend</th></tr>${personaRows}</table></section>
<section><h2>Stuck points, worst first</h2>${ranked.map(card).join("") || "<p>None.</p>"}</section>
<section><h2>Budgets: taps and time per task</h2><table><tr><th>persona</th><th>task</th><th>done</th><th>taps / budget</th><th>time / budget</th><th>ease</th><th>replay id</th></tr>${budgetRows}</table><p><small>Replay one: <code>npx play-bots ux replay &lt;id&gt; --video --shrink</code></small></p></section>
<section><h2>Screens, hardest first</h2><table><tr><th>screen</th><th>ease</th></tr>${screenRows}</table></section>
<section><h2>Where people tapped</h2><div class="heats">${heatHtml}</div></section>
${learn ? `<section><h2>Learning curve</h2><p>The newbie does each task three times on the same device (the app reopened in between). It should never take more taps, and help shouldn't be needed again.</p><table><tr><th>task</th><th>taps</th><th>time</th><th>help opened</th><th></th></tr>${learn}</table>${veteran ? `<p>First time vs someone who knows the game (taps):</p><table><tr><th>task</th><th>newbie</th><th>rules veteran</th></tr>${veteran}</table>` : ""}</section>` : ""}
${inter ? `<section><h2>Interruptions</h2><p>Part-way through a task: a reload, a week away, a phone call, turning the phone, losing the connection — then carrying on.</p><table><tr><th>task</th><th>interruption</th><th>screen before → after</th><th>next step shown</th><th>saved data</th><th>carried on</th><th></th></tr>${inter}</table></section>` : ""}
${undo ? `<section><h2>Mistakes and undo</h2><table>${undo}</table></section>` : ""}
${R.update ? `<section><h2>App update</h2><p>${R.update.ok ? "✓ The app told the player a new version was ready." : "✗ A new version went out and the app never said so."} <a href="${esc(R.update.shot)}">picture</a></p></section>` : ""}
${ab}
${ai ? `<section><h2>The AI stranger</h2>${ai}</section>` : `<section><h2>The AI stranger</h2><p>No sessions yet. In Claude Code: “use the ux-stranger agent to play &lt;goal&gt; as &lt;persona&gt;”.</p></section>`}`;
  fs.writeFileSync(path.join(outDir, "index.html"), html);
  S.worse = require("./trends").worse(prev, hist[hist.length - 1]);
  return S;
}

module.exports = { write, summarise };
