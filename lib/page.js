/* lib/page.js — the small HTML pieces the explore and health reports share: escaping, the page
   frame, finding cards with a step-by-step trail of pictures (what happened before it). */
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const CSS = `body{font:15px/1.5 system-ui,sans-serif;margin:0;padding:16px;max-width:1100px;margin:auto;color:#1d1d1f;background:#fafaf8}h1{margin:.2em 0}h2{margin-top:1.6em;border-bottom:1px solid #ddd}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{padding:4px 8px;border-bottom:1px solid #eee;text-align:left;vertical-align:top}tr.bad td,td.bad{background:#fde8e6}td.meh,tr.meh td{background:#fff6dd}td.ok{background:#e9f7ec}
.big{font-size:40px;font-weight:700}.f{border:1px solid #ddd;border-left:6px solid #999;border-radius:6px;padding:8px 12px;margin:10px 0;background:#fff}.f.fail{border-left-color:#c0392b}.f.warn{border-left-color:#e6a100}.f.note{border-left-color:#888}.f.flaky{border-left-color:#8e44ad}
.sev{text-transform:uppercase;font-size:11px;font-weight:700}.where{color:#555}.trail{display:flex;gap:6px;overflow-x:auto;padding:6px 0}.trail figure{margin:0;flex:0 0 auto;width:150px}.trail img{width:150px;border:1px solid #ccc;border-radius:6px}.trail figcaption{font-size:11px;color:#555}.trail figure.hit img{border:2px solid #c0392b}
code{background:#eee;padding:0 4px;border-radius:3px}small{color:#777}`;

const frame = (title, body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style>${body}`;

// One finding: severity, message, where, detail, how to replay, and the pictures leading up to it.
const card = (f) => `<article class="f ${esc(f.sev || "fail")}"><div><span class="sev">${esc(f.sev || "fail")}</span> <b>${esc(f.message)}</b> <span class="where">${esc(f.where || f.screen || "")}</span>${f.count > 1 ? ` <small>×${f.count}</small>` : ""}</div>${f.detail ? `<div>${esc(f.detail)}</div>` : ""}${f.replay ? `<div><small>Replay: <code>${esc(f.replay)}</code></small></div>` : ""}${trail(f.trail)}</article>`;

const trail = (t) => (t && t.length ? `<div class="trail">${t.map((s, i) => `<figure class="${i === t.length - 1 ? "hit" : ""}"><a href="${esc(s.shot)}"><img loading="lazy" src="${esc(s.shot)}"></a><figcaption>${i + 1}. ${esc(s.label || "")}</figcaption></figure>`).join("")}</div>` : "");

module.exports = { esc, frame, card, trail, CSS };
