/* core/ux/layout.js — how the screen is laid out, measured in the page (for `play-bots ui`).
   Game-neutral: it reads only what is drawn. Installed as an init script; window.__layout gives
     problems(cfg)   what looks broken right now: sideways scroll, a control partly off the screen,
                     something sticking out of its panel, text cut off (no "…"), two controls on top
                     of each other, fixed bars covering most of the screen
     lengthen(pct)   make every visible word longer by pct (0.4 = 40%), as a translation would
     looks(cfg)      the look of every visible control and the fonts, sizes and colours in use
                     (for the consistency checks across screens)
   cfg: { dialog, screen, nav } — CSS, from the adapter's ux block. */
function install() {
  if (window.__layout) return;
  const CTRL = "button, a[href], [role=button], [role=tab], [role=link], summary, input, select, textarea, [tabindex]:not([tabindex='-1'])";
  const vis = (e) => { if (!e || !e.getClientRects().length || e.closest("[hidden],[aria-hidden=true]")) return false; if (e.checkVisibility && !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false; const s = getComputedStyle(e); return s.visibility !== "hidden" && s.opacity !== "0"; };
  const label = (e) => (e.getAttribute("aria-label") || e.innerText || e.value || e.placeholder || e.title || e.tagName.toLowerCase()).replace(/\s+/g, " ").trim().slice(0, 50);
  const parse = (c) => { const m = String(c || "").match(/^rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const alpha = (c) => { const p = parse(c); return p ? p[3] : 0; };
  const hex = (c) => { const p = parse(c); return p && p[3] > 0.05 ? "#" + p.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("") + (p[3] < 1 ? "/" + p[3].toFixed(2) : "") : null; };
  // Which layer a thing is drawn in: fixed (app chrome), sticky (pinned while scrolling) or the page itself.
  const fixedish = (e) => { let sticky = false; for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const p = getComputedStyle(n).position; if (p === "fixed") return "fixed"; if (p === "sticky") sticky = true; } return sticky ? "sticky" : ""; };
  const scrollsX = (e) => { for (let n = e.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) { const o = getComputedStyle(n).overflowX; if ((o === "auto" || o === "scroll") && n.scrollWidth > n.clientWidth + 1) return true; } return false; };
  // A panel: the nearest ancestor that draws a box (border, fill or shadow) and lets content show outside it.
  const panelOf = (e) => {
    for (let n = e.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (/hidden|clip|auto|scroll/.test(s.overflowX)) return null;          // content is clipped or scrolls: not sticking out
      const border = ["Top", "Right", "Bottom", "Left"].some((k) => parseFloat(s["border" + k + "Width"]) > 0 && alpha(s["border" + k + "Color"]) > 0.2);
      if (border || alpha(s.backgroundColor) > 0.5 || (s.boxShadow && s.boxShadow !== "none")) return n;
    }
    return null;
  };
  const top = (cfg) => { const d = [...document.querySelectorAll((cfg && cfg.dialog) || "[role=dialog], dialog[open], .modal-card")].filter(vis); return d[d.length - 1] || null; };
  const textLeaves = (root) => [...root.querySelectorAll("p, span, li, label, small, strong, b, em, h1, h2, h3, h4, h5, td, th, dt, dd, figcaption, div, button, a")].filter((e) => vis(e) && [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim().length > 1));

  window.__layout = {
    problems(cfg) {
      cfg = cfg || {};
      const W = innerWidth, H = innerHeight, out = [], seen = new Set();
      const add = (kind, el, detail) => { const what = el ? label(el) : "the page"; const id = el ? (el.__pbid || (el.__pbid = (window.__pbN = (window.__pbN || 0) + 1))) : 0; const k = kind + "|" + id; if (seen.has(k)) return; seen.add(k); out.push({ kind, what, id, detail }); };
      const sw = document.documentElement.scrollWidth;
      if (sw > W + 1) add("overflow", null, `the page is ${sw - W}px wider than the screen`);
      const root = top(cfg) || document;
      const ctrls = [...root.querySelectorAll(CTRL)].filter((e) => vis(e) && !(e.tagName === "INPUT" && e.type === "hidden"));
      const things = [...new Set(ctrls.concat(textLeaves(root === document ? document.body : root)))];
      for (const e of things.slice(0, 900)) {
        const r = e.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        if (r.right <= 0 || r.left >= W) continue;                           // wholly off screen: a closed drawer, not a problem
        if ((r.left < -1 || r.right > W + 1) && !scrollsX(e)) add("offscreen", e, `${Math.round(r.left < -1 ? -r.left : r.right - W)}px off the ${r.left < -1 ? "left" : "right"} edge`);
        const p = panelOf(e);
        if (p && !scrollsX(e)) { const q = p.getBoundingClientRect(); const over = Math.max(q.left - r.left, r.right - q.right); if (over > 2 && q.width > 40) add("poke", e, `${Math.round(over)}px outside its ${p.getAttribute("role") || p.className.toString().split(/\s+/)[0] || p.tagName.toLowerCase()} panel`); }
        // Cut: text wider/taller than its box, the box clips it, and nothing says it was shortened (no "…", no line clamp).
        const s = getComputedStyle(e);
        if (!/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName)) {
          const clipX = /hidden|clip/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 2 && s.textOverflow !== "ellipsis";
          const clipY = /hidden|clip/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 4 && (s.webkitLineClamp === "none" || !s.webkitLineClamp) && e.clientHeight > 0;
          if ((clipX || clipY) && (e.innerText || "").trim()) add("cut", e, clipX ? `${e.scrollWidth - e.clientWidth}px of text hidden` : `${e.scrollHeight - e.clientHeight}px of text hidden below`);
          else if (/hidden|clip/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 2 && s.textOverflow === "ellipsis" && (e.innerText || "").trim()) add("short", e, `shown as "${(e.innerText || "").trim().slice(0, 12)}…" (${e.scrollWidth - e.clientWidth}px hidden)`);
        }
      }
      // Two controls on top of each other (same layer: content scrolling under a fixed bar is normal).
      const boxes = ctrls.map((e) => ({ e, r: e.getBoundingClientRect(), f: fixedish(e) })).filter((b) => b.r.width > 4 && b.r.height > 4 && b.r.bottom > 0 && b.r.top < H && b.r.right > 0 && b.r.left < W);
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.f !== b.f || a.e.contains(b.e) || b.e.contains(a.e)) continue;
        // A small control placed on a big one (a mark on a tile, a ✕ on a card) is by design; a partial overlap is not.
        const inside = (p, q) => p.r.left >= q.r.left - 1 && p.r.right <= q.r.right + 1 && p.r.top >= q.r.top - 1 && p.r.bottom <= q.r.bottom + 1;
        const ar = a.r.width * a.r.height, br = b.r.width * b.r.height;
        if ((inside(a, b) && ar < 0.35 * br) || (inside(b, a) && br < 0.35 * ar)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w <= 0 || h <= 0) continue;
        const small = Math.min(a.r.width * a.r.height, b.r.width * b.r.height);
        if (w * h > 0.25 * small) add("overlap", a.e, `"${label(a.e)}" and "${label(b.e)}" overlap`);
      }
      // Fixed and sticky bars: together they may leave little room (a phone on its side).
      let bars = 0;
      for (const e of document.querySelectorAll("body *")) { const s = getComputedStyle(e); if (s.position !== "fixed" && s.position !== "sticky") continue; if (!vis(e)) continue; const r = e.getBoundingClientRect(); if (r.width < W * 0.6 || r.height > H * 0.9) continue; if (r.top <= 2 || r.bottom >= H - 2) bars += Math.max(0, Math.min(r.bottom, H) - Math.max(r.top, 0)); }
      if (bars > H * 0.5 && !top(cfg)) add("bars", null, `fixed bars cover ${Math.round((bars / H) * 100)}% of the screen's height`);
      return out;
    },
    // Show the problems in the next picture: outline each one in red and scroll the first into view.
    show(ids) {
      const want = new Set(ids); let first = null;
      for (const e of document.querySelectorAll("body *")) if (want.has(e.__pbid)) { e.dataset.pbMark = "1"; if (!first) first = e; }
      let st = document.getElementById("pb-mark"); if (!st) { st = document.createElement("style"); st.id = "pb-mark"; st.textContent = "[data-pb-mark]{outline:3px solid #e6194b !important;outline-offset:1px !important}"; document.head.appendChild(st); }
      if (first) first.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    },
    unshow() { for (const e of document.querySelectorAll("[data-pb-mark]")) delete e.dataset.pbMark; },
    lengthen(pct) {
      pct = pct || 0.4;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement && !n.parentElement.closest("script, style, textarea, svg, code") && n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
      const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const n of nodes) n.textContent = n.textContent.replace(/[A-Za-zÀ-ÿ]{2,}/g, (w) => w + w.slice(0, Math.ceil(w.length * pct)).toLowerCase());
      for (const e of document.querySelectorAll("input[placeholder], textarea[placeholder]")) e.placeholder = e.placeholder.replace(/[A-Za-zÀ-ÿ]{2,}/g, (w) => w + w.slice(0, Math.ceil(w.length * pct)).toLowerCase());
      return nodes.length;
    },
    looks(cfg) {
      cfg = cfg || {};
      const navEls = cfg.nav ? [...document.querySelectorAll(cfg.nav)] : [];
      const root = top(cfg) || document;
      const ctrls = [...root.querySelectorAll(CTRL)].filter((e) => vis(e) && !(e.tagName === "INPUT" && e.type === "hidden"));
      const controls = ctrls.map((e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); const g = /gradient/.test(s.backgroundImage) ? (s.backgroundImage.match(/rgba?\([^)]*\)/) || [null])[0] : null;
        return { label: label(e), tag: e.tagName.toLowerCase(), current: (e.getAttribute("aria-current") || "false") !== "false" || e.getAttribute("aria-selected") === "true" || e.getAttribute("aria-pressed") === "true", field: /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName), nav: navEls.some((n) => n.contains(e)), font: s.fontFamily.split(",")[0].replace(/["']/g, "").trim(), size: Math.round(parseFloat(s.fontSize)), weight: parseInt(s.fontWeight, 10) || 400, h: Math.round(r.height), w: Math.round(r.width), radius: Math.round(parseFloat(s.borderTopLeftRadius) || 0), fill: hex(g || s.backgroundColor), color: hex(s.color), border: parseFloat(s.borderTopWidth) > 0 ? hex(s.borderTopColor) : null }; });
      const fonts = {}, sizes = {}, colors = {};
      for (const e of textLeaves(root === document ? document.body : root).slice(0, 900)) { const s = getComputedStyle(e); const f = s.fontFamily.split(",")[0].replace(/["']/g, "").trim(); fonts[f] = (fonts[f] || 0) + 1; const z = Math.round(parseFloat(s.fontSize)); sizes[z] = (sizes[z] || 0) + 1; const c = hex(s.color); if (c) colors[c] = (colors[c] || 0) + 1; }
      return { controls, fonts, sizes, colors };
    },
  };
}
module.exports = "(" + install.toString() + ")();";
