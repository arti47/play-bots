/* core/ux/understand.js — does this screen make sense to a beginner? Page script, game-neutral.
   window.__und.text(cfg)    the words really in front of the player (top window only, not covered, not scrolled away)
   window.__und.check(cfg)   faults a program can see without understanding the words → [{ id, level, what }]
   window.__und.boxes()      every text box and the grey words in it (a box must keep one name)
   cfg (from adapter.understand + adapter.ux): dialog, nav, result (CSS) · jargon [{word}] · idea, reason, remind, card, title (CSS)
     talk [regex sources] (rulebook wording that must not be in the main text) · known (page-function source: does the player already
     know something this screen should remind them of?) · ideasText (regex source) · extra (page-function source → [{ id?, what, level? }]: the game's own checks; id defaults to no-next)
     tabs: [names of tabs, if the nav uses pictures] */
const SCRIPT = `
(() => {
  if (window.__und) return;
  const D = { dialog: "[role=dialog], dialog[open], .modal-card", nav: "nav, header, [role=navigation], [role=banner]", title: "h1,h2,h3,legend,[role=heading]", card: "form,fieldset,section,article,.card,.panel,li", reason: "small,[aria-describedby]", ideasText: "idea|help me|suggest|surprise me|roll one|show me|tap (one|the)" };
  const shown = (e) => e && e.getClientRects().length && (!e.checkVisibility || e.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
  const T = (e) => ((e && e.innerText) || "").replace(/\\s+/g, " ").trim();
  const top = (c) => [...document.querySelectorAll(c.dialog)].filter(shown).pop() || null;
  const at = (r) => document.elementFromPoint(Math.min(innerWidth - 2, Math.max(1, r.left + r.width / 2)), Math.min(innerHeight - 2, Math.max(1, (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2)));
  const seen = (e) => { if (!shown(e)) return false; const r = e.getBoundingClientRect(); if (r.bottom < 6 || r.top > innerHeight - 6 || r.right < 2 || r.left > innerWidth - 2 || r.width < 4) return false; const h = at(r); return !h || e.contains(h) || h.contains(e); };
  const field = (e) => e.matches("textarea,input:not([type]),input[type=text],input[type=search]");
  window.__und = {
    text(cfg) {
      const c = Object.assign({}, D, cfg || {}), t = top(c), out = []; let n, last = null; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while ((n = w.nextNode())) { const s = n.nodeValue.replace(/\\s+/g, " ").trim(), e = n.parentElement; if (!s || !e || /^(SCRIPT|STYLE|SYMBOL|OPTION|NOSCRIPT)$/.test(e.tagName) || (t && !t.contains(e)) || !shown(e)) continue;
        const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); if (b.width < 2 || b.height < 2 || b.bottom < 4 || b.top > innerHeight - 4 || b.right < 1 || b.left > innerWidth) continue;
        const h = at(b); if (h && !e.contains(h) && !h.contains(e)) continue;
        const k = e.closest("p,div,button,li,h1,h2,h3,h4,label,small,summary,td,section,header,a"); if (k && k === last) out[out.length - 1] += " " + s; else out.push(s); last = k; }
      document.querySelectorAll("input,textarea,select").forEach((f) => { if ((t && !t.contains(f)) || !seen(f) || /^(checkbox|radio|file|hidden)$/.test(f.type)) return; out.push("[box: " + (f.tagName === "SELECT" ? (f.selectedOptions[0] || {}).textContent : f.value || "empty, grey words: “" + (f.placeholder || "") + "”") + "]"); });
      return out.join("\\n");
    },
    boxes() { return [...document.querySelectorAll("textarea[id],input[id]")].filter((f) => f.placeholder && shown(f)).map((f) => [f.id, f.placeholder]); },
    check(cfg) {
      const c = Object.assign({}, D, cfg || {}), out = [], add = (id, what, level) => out.push({ id, level: level || "unclear", what: String(what).replace(/\\s+/g, " ").trim().slice(0, 180) });
      const t = top(c), root = t || document.body, chrome = (e) => !!e.closest(c.nav), q = (s, r) => [...(r || root).querySelectorAll(s)].filter((e) => seen(e) && (t || !chrome(e)));
      const btns = q("button,[role=button],a[href]"), words = (s) => s.split(" ").filter(Boolean).length, text = this.text(cfg), flat = text.replace(/\\s+/g, " "), ideas = new RegExp(c.ideasText, "i");
      // ---- writing: a finished answer to tap before an empty box; what you must remember is on the screen
      for (const f of q("textarea,input").filter(field)) { const name = [f.placeholder, f.getAttribute("aria-label"), f.id, f.name, f.closest("label") && T(f.closest("label"))].join(" "); if (f.value || f.type === "search" || f.list || /search|find|filter|\\bname\\b|title|e-?mail|password|code|number|date/i.test(name)) continue;
        const box = f.closest(c.dialog + "," + c.card) || f.parentElement; if (!ideas.test(T(box)) && !(c.idea && box.querySelector(c.idea))) add("blank-box", (f.closest("label") ? T(f.closest("label")) + " — " : "") + (f.placeholder || f.id || "a text box")); }
      if (c.known && c.remind && q("textarea").length && !q(c.remind).length) { let k = false; try { k = (0, eval)("(" + c.known + ")")(); } catch (_) {} if (k) add("no-reminder", T(root.querySelector(c.title) || root).slice(0, 60)); }
      // ---- choices: when to pick each one, and why it is offered
      for (const h of q(c.title + ",legend,strong,b").filter((e) => /\\?$/.test(T(e))).slice(0, 4)) { const box = h.closest(c.dialog + "," + c.card) || h.parentElement; if (!box) continue; const B = [...box.querySelectorAll("button,[role=button]")].filter((b) => seen(b) && T(b) && !/^[✕×x]$/i.test(T(b))); const bare = B.filter((b) => words(T(b)) < 4 && !b.querySelector(c.reason) && !b.matches("[aria-describedby]")); if (B.length > 1 && bare.length > 1) add("bare-choice", T(h) + " → " + bare.map(T).slice(0, 6).join(" / "), B.length > 2 ? "unclear" : "rough"); }
      if (c.idea) for (const x of q(c.idea)) { if (!x.querySelector(c.reason)) { add("bare-idea", T(x), "rough"); break; } }
      if (c.idea) for (const x of q(c.idea)) { const s = T(x.querySelector("b,strong") || x); if (/^(they|them|it|he|she|this|that|these|those)\\b/i.test(s) && !/^(it is|it's|it’s) /i.test(s)) { add("who-is-it", s, "rough"); break; } }
      // ---- words
      { const P = q("p,li,small,button,label,td,div").filter((e) => e.childElementCount < 4).map(T); for (const s of c.talk || []) { const re = new RegExp(s, "i"), hit = P.find((x) => re.test(x) && x.length < 400); if (hit) { add("rulebook-talk", hit); break; } } }
      for (const j of c.jargon || []) { const w = j.word || j, W = w.replace(/[^\\w\\s]/g, "\\\\$&"), re = new RegExp("(^|[^\\\\w])" + W + "s?([^\\\\w]|$)", w === w.toLowerCase() ? "i" : ""); const L = text.split("\\n").filter((x) => re.test(x) && x.trim().length > w.length + 3); if (!L.length) continue;
        const told = L.some((x) => new RegExp(W + "s?\\\\b[^.]{0,30}(\\\\bis\\\\b|\\\\bare\\\\b|means|:|=|—|\\\\()", "i").test(x) && words(x) > 5) || (c.help && q(c.help).some((i) => re.test(T(i.parentElement)))); if (!told) add("game-word", w + ": “" + L[0].slice(0, 90) + "”", "rough"); }
      if (c.result) for (const e of q(c.result).slice(0, 2)) { const s = T(e.querySelector("h1,h2,h3,strong,b,[class*=big]") || e); if (/^\\W*(\\d+\\s*[–-]\\s*\\d+|\\d+\\s*[+−-](\\s|$))/.test(s)) add("range-headline", s); }
      { const Q = [...new Set(q(c.title + ",label>span,legend").map(T).filter((x) => /\\?$/.test(x)))]; if (Q.length > 2) add("many-questions", Q.join(" · "), "rough"); }
      // help that sends you to something that isn't there any more
      { const all = [...document.querySelectorAll("button,a,[role=tab],[role=button],summary,h1,h2,h3")].map((e) => (T(e) + " " + (e.getAttribute("aria-label") || "")).toLowerCase()).concat((c.tabs || []).map((x) => String(x).toLowerCase())); const m = flat.match(/\\b(?:the|your|on|to) ([A-Z][a-z]+(?: [A-Z][a-z]+)?) (tab|button|screen|page)\\b/g) || []; for (const x of [...new Set(m)]) { const nm = x.replace(/^\\S+ /, "").replace(/ (tab|button|screen|page)$/, "").toLowerCase(); if (!all.some((l) => l.includes(nm))) add("gone-name", x); } }
      // ---- how it reads
      for (const e of q("button,h1,h2,h3,b,span,p").concat(q("input,textarea").filter(field))) { const s = getComputedStyle(e), f = e.matches("input,textarea"), v = f ? e.value : T(e); if (!v || v.length < 7) continue; if ((e.scrollWidth > e.clientWidth + 3 && (f || s.textOverflow === "ellipsis")) || (e.scrollHeight > e.clientHeight + 6 && (f ? e.tagName === "TEXTAREA" : parseInt(s.webkitLineClamp, 10) > 0))) add("cut-off", v, "rough"); }
      { const n = {}; q("p,li,small,h2,h3").filter((e) => !e.querySelector("p,li")).flatMap((e) => T(e).split(/(?<=[.!?])\\s+/)).filter((x) => words(x) > 5).forEach((x) => { n[x] = (n[x] || 0) + 1; }); Object.keys(n).filter((x) => n[x] > 1).slice(0, 2).forEach((x) => add("repeat", x, "rough")); }
      { const s = q("p,li,small").map(T).flatMap((x) => x.split(/(?<=[.!?:])\\s+/)).find((x) => words(x) > 28); if (s) add("long-sentence", s, "rough"); }
      // ---- buttons
      btns.filter((b) => (b.disabled || b.getAttribute("aria-disabled") === "true") && !b.title && !/locked|full|first|need|already|used|no more|until/i.test(T(b.parentElement))).slice(0, 2).forEach((b) => add("dead-button", T(b) || b.getAttribute("aria-label"), "rough"));
      btns.filter((b) => (b.getAttribute("aria-label") || b.title || "").length > 2 && !/[A-Za-z0-9✕×?ⓘ←‹+−–-]/.test(T(b))).slice(0, 3).forEach((b) => add("picture-only", b.getAttribute("aria-label") || b.title, "rough"));
      { const n = {}; btns.forEach((b) => { const l = T(b); if (l.length > 3 && !b.closest("li,tr,td")) (n[l] = n[l] || []).push(b); }); Object.keys(n).filter((l) => n[l].length > 1).slice(0, 2).forEach((l) => add("same-name", l + " (" + n[l].length + "×)", "rough")); }
      btns.filter((b) => /^\\W*(delete|remove|reset|replace|erase|leave|end|quit)\\b/i.test(T(b)) && words(T(b)) < 4 && !/^\\W*end (my |your |the )?turn/i.test(T(b)) && !b.querySelector(c.reason)).slice(0, 2).forEach((b) => add("risky", T(b), "rough"));
      if (t && ![...t.querySelectorAll("button,a[href],[role=button]")].some((b) => shown(b) && /✕|×|close|done|back|cancel|never mind|not now|not yet|finish|skip|got it|^ok$/i.test(T(b) + " " + (b.getAttribute("aria-label") || "")))) add("no-way-out", T(t).slice(0, 60));
      // ---- the game's own checks (adapter.understand.extra)
      if (c.extra) try { ((0, eval)('(' + c.extra + ')')() || []).forEach((f) => add(f.id || 'no-next', f.what, f.level)); } catch (_) {}
      return out;
    },
  };
})();`;
// what each fault means, in the report's words
const KIND = {
  "blank-box": "A box asks for words, with no idea to tap nearby", "no-reminder": "It asks for words but doesn't show what you already know", "bare-choice": "The buttons don't say when to pick each one", "bare-idea": "An idea doesn't say why it is offered", "who-is-it": "“They” or “it” without saying who or what",
  "rulebook-talk": "Rulebook wording in the main text", "game-word": "A game word isn't explained on this screen", "range-headline": "A result starts with a range of numbers, which reads like an amount", "many-questions": "More than two questions at once", "gone-name": "It names a tab or button that isn't there",
  "cut-off": "Words are cut off", repeat: "The same sentence twice", "long-sentence": "A sentence of more than 28 words", "dead-button": "A greyed-out button doesn't say why", "picture-only": "A button is only a picture", "same-name": "Two buttons with the same words", risky: "A button that removes or ends something doesn't say what happens",
  "no-next": "Nothing says what to do next", "no-way-out": "No visible way to close it or go back", "name-changes": "The same box has different names on different screens", "open-failed": "A screen couldn't be opened", error: "A page error" };
module.exports = { SCRIPT, KIND };
