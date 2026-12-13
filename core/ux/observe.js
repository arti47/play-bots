/* core/ux/observe.js — what a person sees, measured in the page. Game-neutral: it reads only what
   is on screen (visible controls, their size, place, colour and words), never test tags or app code.
   Installed as an init script; window.__ux.snapshot(cfg) returns one picture of the screen:
     controls   every visible control: label, box, prominence, primary?, close/back/nav?, disabled
     dialog     the top open dialog (title, controls) or null
     words      visible text (for jargon and reading level), headings
     signature  a short name for "this screen" (route + dialog title) used to group findings
   cfg (from the adapter's ux block): { nav, help, explained, result, dialog, screen } — CSS. */
module.exports = `
(() => {
  if (window.__ux) return;
  // Visible to a person: laid out, not hidden, and not inside a closed <details> (whose contents keep their boxes in Chrome).
  const vis = (e) => { if (!e || !e.getClientRects().length || e.closest("[hidden],[aria-hidden=true]")) return false; if (e.checkVisibility && !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false; const s = getComputedStyle(e); return s.visibility !== "hidden" && s.opacity !== "0"; };
  // Colours as [r,g,b,a] (0–255, alpha 0–1): rgb()/rgba() and color(srgb …) (what color-mix() computes to). Unknown → null.
  const parse = (c) => { c = String(c || ""); let m = c.match(/^rgba?\\(([^)]+)\\)/); if (m) { const p = m[1].split(/[\\s,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    m = c.match(/^color\\(srgb\\s+([^)]+)\\)/); if (m) { const p = m[1].split(/[\\s/]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1]; } return null; };
  const lum = (c) => { const p = parse(c); if (!p) return null; const [r, g, b] = p.slice(0, 3).map((v) => { v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const alpha = (c) => { const p = parse(c); return p ? p[3] : (/transparent/.test(String(c)) ? 0 : 1); };
  const bgOf = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (alpha(c) > 0.5) return c; } return "rgb(255,255,255)"; };
  // A control's fill: the first colour of its background gradient (painted over the colour), else its background colour (many apps
  // paint their main button with a gradient and leave background-color transparent).
  const fillOf = (s) => { const c = s.backgroundColor; const g = s.backgroundImage || ""; if (/gradient/.test(g)) { const m = g.match(/(rgba?\\([^)]*\\)|color\\(srgb[^)]*\\))/); if (m) return m[1]; } return c; };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); if (x == null || y == null) return 21; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const sat = (c) => { const p = parse(c); if (!p) return 0; const [r, g, b] = p; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };
  const label = (e) => (e.getAttribute("aria-label") || e.innerText || e.value || e.title || "").replace(/\\s+/g, " ").trim();
  const CTRL = "button, a[href], [role=button], [role=tab], [role=link], summary, input, select, textarea, [tabindex]:not([tabindex='-1'])";
  const CLOSE = /^(✕|×|x|close|cancel|dismiss|done|ok|got it|back|←.*)$/i;
  const words = (t) => (t.match(/[A-Za-zÀ-ÿ'’]+/g) || []);
  const syll = (w) => { w = w.toLowerCase().replace(/[^a-z]/g, ""); if (w.length <= 3) return 1; w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, ""); const m = w.match(/[aeiouy]{1,2}/g); return m ? m.length : 1; };
  // What sits on top of a control's centre, if it isn't the control itself (a tour bubble, a banner, a toast).
  const coveredBy = (e, r) => { const x = r.left + r.width / 2, y = r.top + r.height / 2; if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null; const h = document.elementFromPoint(x, y); if (!h || e.contains(h) || h.contains(e)) return null; if (h.closest("header, nav, [role=banner], [role=navigation]")) return null;   /* page chrome content scrolls under — not a cover */ const c = h.closest("[role=dialog], [role=alert], [class]") || h; return (label(c) || c.getAttribute("class") || c.tagName).toString().replace(/\\s+/g, " ").trim().slice(0, 50) || c.tagName.toLowerCase(); };
  window.__ux = {
    taps: [],
    cfg: {},
    snapshot(cfg) {
      cfg = Object.assign({}, this.cfg, cfg || {}); this.cfg = cfg;
      const W = innerWidth, H = innerHeight;
      const dialogs = [...document.querySelectorAll(cfg.dialog || "[role=dialog], dialog[open], .modal-card")].filter(vis);
      const top = dialogs[dialogs.length - 1] || null;
      const scope = top || document.querySelector(cfg.screen || "main, #screen, body") || document.body;
      const navEls = cfg.nav ? [...document.querySelectorAll(cfg.nav)] : [];
      const inNav = (e) => navEls.some((n) => n.contains(e));
      const isHelp = (e) => cfg.help ? e.matches(cfg.help) || !!e.closest(cfg.help) : /^(ⓘ|i|\\?|help)$/i.test(label(e));
      const els = [...(top || document).querySelectorAll(CTRL)].filter((e) => vis(e) && !(e.tagName === "INPUT" && e.type === "hidden"));
      const controls = els.map((e, i) => {
        const r = e.getBoundingClientRect(), s = getComputedStyle(e);
        const bg = fillOf(s), fg = s.color, under = bgOf(e.parentElement || e);
        const filled = alpha(bg) > 0.5 && contrast(bg, under) > 1.4;
        const area = Math.max(0, Math.min(r.width, W)) * Math.max(0, Math.min(r.height, H));
        const fs = parseFloat(s.fontSize) || 14, fw = parseInt(s.fontWeight, 10) || 400;
        let prom = Math.sqrt(area) * (filled ? 1.8 + sat(bg) : 1) * (fw >= 600 ? 1.15 : 1) * (fs / 14);
        if (e.disabled || e.getAttribute("aria-disabled") === "true") prom *= 0.3;
        const lab = label(e);
        return { i, label: lab.slice(0, 80), seen: (e.innerText || e.value || "").replace(/\\s+/g, " ").trim().slice(0, 80), named: !!(e.getAttribute("aria-label") || e.getAttribute("aria-labelledby")), tag: e.tagName.toLowerCase(), cls: String(e.className && e.className.baseVal != null ? e.className.baseVal : e.className || "").trim().split(/\\s+/).slice(0, 2).join("."), role: e.getAttribute("role") || "", x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height),
          disabled: !!e.disabled || e.getAttribute("aria-disabled") === "true", filled, prom: Math.round(prom), nav: inNav(e), current: e.getAttribute("aria-current") != null && e.getAttribute("aria-current") !== "false" || e.getAttribute("aria-selected") === "true", help: isHelp(e), close: CLOSE.test(lab) || /close|dismiss/i.test(e.getAttribute("aria-label") || ""),
          field: /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName), inline: s.display === "inline" && !!(e.parentElement && (e.parentElement.innerText || "").trim().length > (lab.length + 3)), cut: !/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 4) && /hidden|clip/.test(s.overflowX + s.overflowY) && !/auto|scroll/.test(s.overflowX + s.overflowY), contrast: +contrast(fg, filled ? bg : under).toFixed(2), onScreen: r.bottom > 0 && r.top < H && r.right > 0 && r.left < W, covered: coveredBy(e, r) };
      });
      // The current tab / mode (aria-current, aria-selected) shows where you are; it is not a next step.
      const acts = controls.filter((c) => !c.nav && !c.current && !c.inline && !c.disabled && !c.help && !c.field && c.label);
      const sorted = [...acts].sort((a, b) => b.prom - a.prom);
      const best = sorted[0];
      const primary = best && (!sorted[1] || best.prom >= sorted[1].prom * 1.25) ? best : null;
      // Big non-control things that catch the eye (pictures, big numbers, bold words) — for the attention check.
      // Headings are left out: a big title saying where you are is not a distraction.
      const eye = [...scope.querySelectorAll("img, svg, canvas, [class*=result], strong, b")].filter((e) => !e.closest("h1,h2,h3,button,a,[role=button]")).filter(vis).map((e) => { const r = e.getBoundingClientRect(); const fs = parseFloat(getComputedStyle(e).fontSize) || 14; return { what: e.tagName.toLowerCase(), res: !!(cfg.result && e.closest(cfg.result)), text: (e.textContent || "").trim().slice(0, 40), prom: Math.round(Math.sqrt(Math.min(r.width, W) * Math.min(r.height, H)) * (fs / 14)), y: Math.round(r.top) }; }).sort((a, b) => b.prom - a.prom).slice(0, 3);
      const text = (scope.innerText || "").replace(/\\s+/g, " ").trim();
      // Reading level from prose only (paragraphs and list items of 6+ words, not control labels or lists of names).
      const prose = [...scope.querySelectorAll("p, li, dd, blockquote")].filter((e) => vis(e) && !e.closest(CTRL) && words(e.innerText || "").length >= 6).map((e) => (e.innerText || "").replace(/\\s+/g, " ").trim()).join(" ");
      const sentences = prose.split(/[.!?…]+(\\s|$)/).filter((x) => x && words(x).length >= 3);
      const ws = words(prose);
      const grade = sentences.length && ws.length >= 30 ? +(0.39 * (ws.length / sentences.length) + 11.8 * (ws.reduce((n, w) => n + syll(w), 0) / ws.length) - 15.59).toFixed(1) : 0;
      const explainedEls = cfg.explained ? [...scope.querySelectorAll(cfg.explained)].filter(vis) : [];
      const explained = new Set(explainedEls.map((e) => (e.textContent || "").trim().toLowerCase()));
      const lowText = [...scope.querySelectorAll("p, span, li, label, small, div")].filter((e) => vis(e) && e.childElementCount === 0 && (e.textContent || "").trim().length > 2).slice(0, 400).map((e) => { const s = getComputedStyle(e); return { text: e.textContent.trim().slice(0, 40), c: +contrast(s.color, bgOf(e)).toFixed(2), fs: parseFloat(s.fontSize) || 14 }; }).filter((t) => t.c < (t.fs >= 18 ? 3 : 4.5));
      const results = cfg.result ? [...scope.querySelectorAll(cfg.result)].filter(vis).map((e) => (e.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 200)) : [];
      const title = top ? ((top.querySelector("h1,h2,h3,[class*=title]") || {}).textContent || "").trim().slice(0, 60) : "";
      const route = (typeof cfg.route === "string" && cfg.route) ? (() => { try { return (0, eval)(cfg.route)(); } catch (_) { return ""; } })() : (location.hash || document.title || "").slice(0, 40);
      let storage = 0; try { for (let k = 0; k < localStorage.length; k++) { const key = localStorage.key(k); storage += key.length + (localStorage.getItem(key) || "").length; } } catch (_) {}
      return { route: String(route || ""), dialog: top ? { title, count: dialogs.length } : null, signature: (route || "?") + (top ? " › " + (title || "dialog") : ""),
        controls, primary: primary ? primary.i : null, bestProm: best ? best.prom : 0, eye, text: text.slice(0, 3000), headings: [...scope.querySelectorAll("h1,h2,h3")].filter(vis).map((h) => h.textContent.trim().slice(0, 60)).slice(0, 6),
        explained: [...explained].slice(0, 200), grade, lowContrast: lowText.slice(0, 8), results, storage, W, H, overflowX: document.documentElement.scrollWidth > innerWidth + 1, fontScale: parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 };
    },
    // A quick fingerprint of the screen (to tell whether a tap changed anything).
    hash() { const d = [...document.querySelectorAll("[role=dialog], dialog[open], .modal-card")].filter(vis).length; const t = (document.body.innerText || "").length; const c = document.querySelectorAll("button").length; return d + ":" + t + ":" + c + ":" + location.hash + ":" + (document.activeElement ? document.activeElement.tagName : ""); },
    // Wait until the page stops changing (no DOM mutation for quietMs), max maxMs. Returns ms waited.
    settle(quietMs = 160, maxMs = 3000) { return new Promise((res) => { const t0 = performance.now(); let last = t0; const mo = new MutationObserver(() => { last = performance.now(); }); mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); const tick = () => { const n = performance.now(); if (n - last >= quietMs || n - t0 >= maxMs) { mo.disconnect(); res(Math.round(last - t0)); } else setTimeout(tick, 40); }; setTimeout(tick, 40); }); },
    // Press the visible control best matching a label (top dialog first). Returns its box, or null.
    // Is a control with this label visible (top dialog first)? For tasks that branch on what's on screen.
    sees(text) { const want = String(text).toLowerCase(); return [...document.querySelectorAll(CTRL)].some((e) => vis(e) && !e.disabled && (label(e).toLowerCase().includes(want) || (e.innerText || "").toLowerCase().includes(want))); },
    find(text, opts) {
      opts = opts || {};
      const want = String(text).toLowerCase();
      const dialogs = [...document.querySelectorAll(this.cfg.dialog || "[role=dialog], dialog[open], .modal-card")].filter(vis);
      const roots = opts.anywhere ? [document] : [dialogs[dialogs.length - 1], document].filter(Boolean);
      for (const root of roots) {
        const cs = [...root.querySelectorAll(CTRL)].filter((e) => vis(e) && !e.disabled);
        // By its name, or by the words it shows (a person taps what they see, even when its name says otherwise).
        const seen = (e) => (e.innerText || e.value || "").replace(/\\s+/g, " ").trim().toLowerCase();
        const hit = cs.find((e) => label(e).toLowerCase() === want) || cs.find((e) => seen(e) === want) || cs.find((e) => label(e).toLowerCase().startsWith(want)) || cs.find((e) => seen(e).startsWith(want)) || cs.find((e) => label(e).toLowerCase().includes(want)) || cs.find((e) => seen(e).includes(want));
        if (hit) { hit.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }); const r = hit.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), label: label(hit).slice(0, 60), covered: coveredBy(hit, r) }; }
      }
      return null;
    },
    // Controls numbered the way the stranger bot sees them.
    numbered() { const s = this.snapshot(); return s.controls.filter((c) => c.onScreen || !s.dialog).map((c) => ({ n: c.i, label: c.label || "(" + c.tag + ")", disabled: c.disabled, field: c.field, x: c.x + c.w / 2, y: c.y + c.h / 2 })); },
    tapAt(i) { const CT = [...(([...document.querySelectorAll(this.cfg.dialog || "[role=dialog], dialog[open], .modal-card")].filter(vis).pop()) || document).querySelectorAll(CTRL)].filter((e) => vis(e) && !(e.tagName === "INPUT" && e.type === "hidden")); const e = CT[i]; if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), label: label(e).slice(0, 60), field: /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) }; },
  };
  // Every real tap, for heatmaps, dead taps and rage taps.
  addEventListener("pointerdown", (ev) => { const t = ev.target.closest ? ev.target.closest(CTRL) : null; window.__ux.taps.push({ t: Date.now(), x: ev.clientX, y: ev.clientY, on: t ? label(t).slice(0, 40) : null }); }, true);
})();
`;
